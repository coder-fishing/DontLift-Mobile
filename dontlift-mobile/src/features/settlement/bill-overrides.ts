import {
  collection, doc, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import {
  calculateBillSharesWithOverrides,
  type BillAllocationMember,
} from './bill-allocation';
import {
  BillRepositoryError,
  type BillRepositoryDependencies,
  type ApplyBillOverridesCommand,
  type BillShare,
  type PublishedBill,
} from './bill-repository-contract';
import {
  BILL_REQUEST_ID_PATTERN,
  isValidReceiptEvidencePath,
  makePublishedBill,
  mapBillRepositoryError,
  matchBillOverrides,
  parseBillShares,
} from './bill-repository-shared';

/** Chỉnh phần chia bằng phiên bản mới, giữ compare-and-swap và khóa sau lần trả đầu. */
export function createBillOverrideOperations(dependencies: BillRepositoryDependencies) {
  return {
    /** Công bố phần chia theo revision; dữ liệu chờ chỉ hiện sau khi đổi con trỏ phiên bản. */
    async applyOverrides(
      command: ApplyBillOverridesCommand,
      rosterMemberUids: readonly string[],
    ): Promise<PublishedBill> {
      const actor = dependencies.auth.currentUser;
      if (!actor) throw new BillRepositoryError('unauthenticated');
      if (command.version !== 1 || !BILL_REQUEST_ID_PATTERN.test(command.roomId) || !BILL_REQUEST_ID_PATTERN.test(command.requestId)
        || !Number.isSafeInteger(command.expectedRevision) || command.expectedRevision < 0
        || rosterMemberUids.length === 0 || rosterMemberUids.length > 498
        || rosterMemberUids.some(uid => typeof uid !== 'string' || !uid)
        || new Set(rosterMemberUids).size !== rosterMemberUids.length || !Array.isArray(command.overrides)) {
        throw new BillRepositoryError('invalid-argument');
      }
      for (const override of command.overrides) {
        if (!override || typeof override.uid !== 'string' || override.uid.length === 0) {
          throw new BillRepositoryError('invalid-argument');
        }
      }

      const roomRef = doc(dependencies.firestore, 'rooms', command.roomId);
      const hostRef = doc(dependencies.firestore, 'rooms', command.roomId, 'members', actor.uid);
      const detailRef = doc(dependencies.firestore, 'rooms', command.roomId, 'settlementDetails', 'current');
      const manifestRef = doc(dependencies.firestore, 'rooms', command.roomId, 'billOverrides', command.requestId);
      const receiptRef = doc(dependencies.firestore, 'rooms', command.roomId, 'billOverrideCommands', command.requestId);
      const memberRef = (uid: string) => doc(dependencies.firestore, 'rooms', command.roomId, 'members', uid);
      const shareRef = (uid: string) => doc(dependencies.firestore, 'rooms', command.roomId, 'billOverrides', command.requestId, 'shares', uid);
      const normalizedOverrides = [...command.overrides].sort((a, b) => a.uid < b.uid ? -1 : a.uid > b.uid ? 1 : 0);

      const readVersionShares = async (requestId: string, expectedShareUids: readonly string[]): Promise<BillShare[]> => {
        const snapshot = await getDocsFromServer(collection(dependencies.firestore, 'rooms', command.roomId, 'billOverrides', requestId, 'shares'));
        if (snapshot.size !== expectedShareUids.length || snapshot.docs.some(item => item.id !== item.data().uid
          || item.data().requestId !== requestId || !expectedShareUids.includes(item.id))) {
          throw new BillRepositoryError('failed-precondition');
        }
        return parseBillShares(snapshot.docs.map(item => item.data()));
      };

      const readReceipt = async (): Promise<PublishedBill | null> => {
        const receipt = await getDocFromServer(receiptRef);
        if (!receipt.exists()) return null;
        const saved = receipt.data();
        if (saved.requestId !== command.requestId || saved.roomId !== command.roomId || saved.hostUid !== actor.uid
          || saved.expectedRevision !== command.expectedRevision || saved.billRevision !== command.expectedRevision + 1
          || !matchBillOverrides(saved.overrides, normalizedOverrides) || !Array.isArray(saved.shareUids)
          || saved.shareUids.some((uid: unknown) => typeof uid !== 'string') || saved.shareUids.length !== saved.shareCount
          || saved.shareCount !== rosterMemberUids.length || saved.totalBillVnd !== saved.sumShareVnd) {
          throw new BillRepositoryError('already-exists');
        }
        const shares = await readVersionShares(command.requestId, saved.shareUids);
        const currentRoom = await getDocFromServer(roomRef);
        if (!currentRoom.exists()) throw new BillRepositoryError('failed-precondition');
        const evidencePath = currentRoom.data().receiptEvidencePath;
        if (evidencePath != null && !isValidReceiptEvidencePath(command.roomId, evidencePath)) {
          throw new BillRepositoryError('failed-precondition');
        }
        return { ...makePublishedBill(command.roomId, command.requestId, saved.totalBillVnd, shares,
          typeof evidencePath === 'string' ? evidencePath : undefined),
          billRevision: saved.billRevision, overrideApplied: true };
      };

      try {
        // Replay trước khi đọc roster để retry sau commit vẫn hoạt động nếu mạng chập chờn.
        const savedResult = await readReceipt();
        if (savedResult) return savedResult;

        const roomSnapshot = await getDocFromServer(roomRef);
        if (!roomSnapshot.exists()) throw new BillRepositoryError('not-found');
        const roomData = roomSnapshot.data();
        if (roomData.calculationVersion !== 1 || !Number.isSafeInteger(roomData.totalBillVnd)
          || !Number.isSafeInteger(roomData.billShareCount) || rosterMemberUids.length !== roomData.billShareCount) {
          throw new BillRepositoryError('failed-precondition');
        }

        const frozenMembers: BillAllocationMember[] = [];
        for (let offset = 0; offset < rosterMemberUids.length; offset += 8) {
          const uidBatch = rosterMemberUids.slice(offset, offset + 8);
          const snapshots = await Promise.all(uidBatch.map(uid => getDocFromServer(memberRef(uid))));
          for (let index = 0; index < snapshots.length; index += 1) {
            const member = snapshots[index];
            if (!member.exists() || !['ACTIVE', 'EARLY_EXIT'].includes(member.data().status)) {
              throw new BillRepositoryError('failed-precondition');
            }
            frozenMembers.push({ uid: uidBatch[index], penaltyScore: member.data().penaltyScore });
          }
        }
        const calculated = calculateBillSharesWithOverrides(roomData.totalBillVnd, frozenMembers, normalizedOverrides);
        const sortedUids = calculated.shares.map(share => share.uid);
        const expectedUids = [...rosterMemberUids].sort();
        if (sortedUids.length !== expectedUids.length
          || sortedUids.some((uid, index) => uid !== expectedUids[index])) {
          throw new BillRepositoryError('failed-precondition');
        }

        const prepared = await runTransaction(dependencies.firestore, async transaction => {
          const [room, host, detail, manifest, receipt] = await Promise.all([
            transaction.get(roomRef), transaction.get(hostRef), transaction.get(detailRef),
            transaction.get(manifestRef), transaction.get(receiptRef),
          ]);
          if (!room.exists()) throw new BillRepositoryError('not-found');
          if (!host.exists() || room.data().hostId !== actor.uid || host.data().role !== 'HOST' || host.data().status !== 'ACTIVE') {
            throw new BillRepositoryError('permission-denied');
          }
          if (receipt.exists()) return { kind: 'published' as const };
          const data = room.data();
          const revision = Number.isSafeInteger(data.billRevision) ? data.billRevision : 0;
          const paidCount = Number.isSafeInteger(data.billPaidCount) ? data.billPaidCount : 0;
          if (data.status !== 'COMPLETED' || data.reconciliationStatus !== 'FINALIZED'
            || data.calculationVersion !== 1 || revision !== command.expectedRevision || paidCount > 0
            || !detail.exists() || !(detail.data().expiresAt instanceof Timestamp)) {
            throw new BillRepositoryError('failed-precondition');
          }
          if (manifest.exists()) {
            const saved = manifest.data();
            if (saved.status !== 'PREPARING' || saved.hostUid !== actor.uid || saved.expectedRevision !== command.expectedRevision
              || saved.totalBillVnd !== data.totalBillVnd || !matchBillOverrides(saved.overrides, normalizedOverrides)
              || saved.shareCount !== calculated.shares.length || !Array.isArray(saved.shareUids)
              || saved.shareUids.length !== sortedUids.length
              || saved.shareUids.some((uid: unknown, index: number) => uid !== sortedUids[index])) {
              throw new BillRepositoryError('already-exists');
            }
            return { kind: 'preparing' as const };
          }
          transaction.set(manifestRef, {
            version: 1,
            requestId: command.requestId,
            roomId: command.roomId,
            hostUid: actor.uid,
            expectedRevision: command.expectedRevision,
            billRevision: command.expectedRevision + 1,
            totalBillVnd: data.totalBillVnd,
            calculationVersion: 1,
            shareCount: calculated.shares.length,
            shareUids: sortedUids,
            sumShareVnd: calculated.sumShareVnd,
            overrides: normalizedOverrides,
            status: 'PREPARING',
            createdAt: serverTimestamp(),
          });
          return { kind: 'preparing' as const };
        });
        if (prepared.kind === 'published') {
          const result = await readReceipt();
          if (!result) throw new BillRepositoryError('failed-precondition');
          return result;
        }

        for (let offset = 0; offset < calculated.shares.length; offset += 8) {
          const chunk = calculated.shares.slice(offset, offset + 8);
          await runTransaction(dependencies.firestore, async transaction => {
            const [room, host, detail, manifest, savedShares] = await Promise.all([
              transaction.get(roomRef), transaction.get(hostRef), transaction.get(detailRef), transaction.get(manifestRef),
              Promise.all(chunk.map(share => transaction.get(shareRef(share.uid)))),
            ]);
            if (!room.exists() || !host.exists() || !detail.exists() || !manifest.exists()) throw new BillRepositoryError('failed-precondition');
            const data = room.data();
            const preparation = manifest.data();
            if (data.status !== 'COMPLETED' || data.reconciliationStatus !== 'FINALIZED' || data.hostId !== actor.uid
              || data.calculationVersion !== 1 || (Number.isSafeInteger(data.billRevision) ? data.billRevision : 0) !== command.expectedRevision
              || (Number.isSafeInteger(data.billPaidCount) ? data.billPaidCount : 0) > 0
              || host.data().role !== 'HOST' || host.data().status !== 'ACTIVE'
              || !(detail.data().expiresAt instanceof Timestamp)
              || preparation.status !== 'PREPARING' || preparation.hostUid !== actor.uid
              || preparation.expectedRevision !== command.expectedRevision || preparation.requestId !== command.requestId) {
              throw new BillRepositoryError('failed-precondition');
            }
            for (let index = 0; index < chunk.length; index += 1) {
              const share = chunk[index];
              const saved = savedShares[index];
              if (saved.exists()) {
                const previous = saved.data();
                if (previous.uid !== share.uid || previous.shareVnd !== share.shareVnd || previous.requestId !== command.requestId) {
                  throw new BillRepositoryError('failed-precondition');
                }
              } else {
                transaction.set(shareRef(share.uid), { uid: share.uid, shareVnd: share.shareVnd,
                  requestId: command.requestId, updatedAt: serverTimestamp() });
              }
            }
          });
        }

        // Chỉ giao dịch này đổi con trỏ phiên bản; các share đã staging vẫn ẩn với Member.
        await runTransaction(dependencies.firestore, async transaction => {
          const [room, host, detail, manifest, receipt] = await Promise.all([
            transaction.get(roomRef), transaction.get(hostRef), transaction.get(detailRef),
            transaction.get(manifestRef), transaction.get(receiptRef),
          ]);
          if (!room.exists() || !host.exists() || !detail.exists() || !manifest.exists()) throw new BillRepositoryError('failed-precondition');
          if (receipt.exists()) return;
          const data = room.data();
          const preparation = manifest.data();
          const revision = Number.isSafeInteger(data.billRevision) ? data.billRevision : 0;
          const paidCount = Number.isSafeInteger(data.billPaidCount) ? data.billPaidCount : 0;
          if (data.status !== 'COMPLETED' || data.reconciliationStatus !== 'FINALIZED' || data.hostId !== actor.uid
            || data.calculationVersion !== 1 || revision !== command.expectedRevision || paidCount > 0
            || host.data().role !== 'HOST' || host.data().status !== 'ACTIVE'
            || !(detail.data().expiresAt instanceof Timestamp)
            || preparation.status !== 'PREPARING' || preparation.hostUid !== actor.uid
            || preparation.requestId !== command.requestId || preparation.expectedRevision !== command.expectedRevision
            || preparation.sumShareVnd !== data.totalBillVnd || preparation.shareCount !== data.billShareCount) {
            throw new BillRepositoryError('failed-precondition');
          }
          transaction.update(roomRef, { billOverrideRequestId: command.requestId,
            billRevision: command.expectedRevision + 1, billLastOverrideAt: serverTimestamp() });
          transaction.update(manifestRef, { status: 'PUBLISHED', publishedAt: serverTimestamp() });
          transaction.set(receiptRef, {
            version: 1, requestId: command.requestId, roomId: command.roomId, hostUid: actor.uid,
            expectedRevision: command.expectedRevision, billRevision: command.expectedRevision + 1,
            totalBillVnd: data.totalBillVnd, calculationVersion: 1, shareCount: calculated.shares.length,
            shareUids: sortedUids, sumShareVnd: calculated.sumShareVnd, overrides: normalizedOverrides,
            createdAt: serverTimestamp(),
          });
        });
        const result = await readReceipt();
        if (!result) throw new BillRepositoryError('failed-precondition');
        return result;
      } catch (error) { throw mapBillRepositoryError(error); }
    },


  };
}

