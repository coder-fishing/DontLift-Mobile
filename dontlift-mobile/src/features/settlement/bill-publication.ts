import {
  collection, doc, getDocFromServer, getDocsFromServer, runTransaction, serverTimestamp, Timestamp,
} from 'firebase/firestore';
import {
  calculateBillSharesWithOverrides,
  calculateDefaultBillShares,
  type BillAllocationMember,
} from './bill-allocation';
import {
  BillRepositoryError,
  type BillRepositoryDependencies,
  type CalculateBillCommand,
  type PublishedBill,
} from './bill-repository-contract';
import {
  BILL_REQUEST_ID_PATTERN,
  isValidReceiptEvidencePath,
  makePublishedBill,
  mapBillRepositoryError,
  parseBillShares,
} from './bill-repository-shared';

/** Công bố bill lần đầu và đọc phiên bản bill đang được phòng sử dụng. */
export function createBillPublicationOperations(dependencies: BillRepositoryDependencies) {
  return {
    /** Tính bill, ghi dữ liệu chờ và công bố bằng một transaction cuối cùng. */
    async publish(command: CalculateBillCommand, rosterMemberUids: readonly string[]): Promise<PublishedBill> {
      const actor = dependencies.auth.currentUser;
      if (!actor) throw new BillRepositoryError('unauthenticated');
      if (command.version !== 1 || !BILL_REQUEST_ID_PATTERN.test(command.roomId) || !BILL_REQUEST_ID_PATTERN.test(command.requestId)
        || !Number.isSafeInteger(command.totalBillVnd) || command.totalBillVnd < 1_000
        || (command.receiptEvidencePath !== undefined
          && !isValidReceiptEvidencePath(command.roomId, command.receiptEvidencePath))
        || rosterMemberUids.length === 0
        || rosterMemberUids.some(uid => typeof uid !== 'string' || uid.length === 0)
        || new Set(rosterMemberUids).size !== rosterMemberUids.length) {
        throw new BillRepositoryError('invalid-argument');
      }
      // Chừa hai write cho metadata của room và receipt trong giới hạn 500 writes/transaction.
      if (rosterMemberUids.length > 498) throw new BillRepositoryError('too-many-room-members');

      const roomRef = doc(dependencies.firestore, 'rooms', command.roomId);
      const hostRef = doc(dependencies.firestore, 'rooms', command.roomId, 'members', actor.uid);
      const detailRef = doc(dependencies.firestore, 'rooms', command.roomId, 'settlementDetails', 'current');
      const receiptRef = (requestId: string) => doc(dependencies.firestore, 'rooms', command.roomId, 'billCommands', requestId);
      const preparationRef = doc(dependencies.firestore, 'rooms', command.roomId, 'billPreparations', 'current');
      const memberRef = (uid: string) => doc(dependencies.firestore, 'rooms', command.roomId, 'members', uid);
      const shareRef = (uid: string) => doc(dependencies.firestore, 'rooms', command.roomId, 'billShares', uid);

      const readCommittedBill = async (requestId: string, expectedTotal: number): Promise<PublishedBill> => {
        const receipt = await getDocFromServer(receiptRef(requestId));
        if (!receipt.exists()) throw new BillRepositoryError('failed-precondition');
        const saved = receipt.data();
        if (saved.requestId !== requestId || saved.hostUid !== actor.uid || saved.roomId !== command.roomId
          || saved.totalBillVnd !== expectedTotal || saved.calculationVersion !== 1
          || !Array.isArray(saved.shareUids) || saved.shareUids.length !== saved.shareCount
          || new Set(saved.shareUids).size !== saved.shareCount
          || saved.shareUids.some((uid: unknown) => typeof uid !== 'string')) {
          throw new BillRepositoryError('failed-precondition');
        }
        const snapshot = await getDocsFromServer(collection(dependencies.firestore, 'rooms', command.roomId, 'billShares'));
        if (snapshot.size !== saved.shareCount
          || snapshot.docs.some(item => item.data().requestId !== requestId || item.data().uid !== item.id)
          || snapshot.docs.some(item => !saved.shareUids.includes(item.id))
          || saved.shareUids.some((uid: string) => !snapshot.docs.some(item => item.id === uid))) {
          throw new BillRepositoryError('failed-precondition');
        }
        const savedShares = parseBillShares(snapshot.docs.map(item => item.data()));
        if (savedShares.length !== saved.shareCount) throw new BillRepositoryError('failed-precondition');
        const evidencePath = saved.receiptEvidencePath;
        if ((evidencePath != null && !isValidReceiptEvidencePath(command.roomId, evidencePath))
          || (command.receiptEvidencePath != null && command.receiptEvidencePath !== evidencePath)) {
          throw new BillRepositoryError('failed-precondition');
        }
        return makePublishedBill(command.roomId, requestId, expectedTotal, savedShares,
          typeof evidencePath === 'string' ? evidencePath : undefined);
      };

      try {
        // Bỏ qua lần đọc roster khi replay đã publish để tiết kiệm read quota của Spark.
        const frozenMembers: BillAllocationMember[] = [];
        const currentRoom = await getDocFromServer(roomRef);
        if (!currentRoom.exists()) throw new BillRepositoryError('not-found');
        if (currentRoom.data().calculationVersion !== 1) {
          // Room FINALIZED khóa điểm; đọc riêng từng member tránh transaction Rules access-call budget khi roster lớn.
          for (let offset = 0; offset < rosterMemberUids.length; offset += 8) {
            const uidBatch = rosterMemberUids.slice(offset, offset + 8);
            const memberSnapshots = await Promise.all(uidBatch.map(uid => getDocFromServer(memberRef(uid))));
            for (let index = 0; index < memberSnapshots.length; index += 1) {
              const member = memberSnapshots[index];
              if (!member.exists() || !['ACTIVE', 'EARLY_EXIT'].includes(member.data().status)) {
                throw new BillRepositoryError('room-member-inactive');
              }
              frozenMembers.push({ uid: uidBatch[index], penaltyScore: member.data().penaltyScore });
            }
          }
        }

        const prepared = await runTransaction(dependencies.firestore, async transaction => {
          const [roomSnapshot, hostSnapshot, detailSnapshot, preparationSnapshot] = await Promise.all([
            transaction.get(roomRef), transaction.get(hostRef), transaction.get(detailRef), transaction.get(preparationRef),
          ]);
          if (!roomSnapshot.exists()) throw new BillRepositoryError('not-found');
          if (!hostSnapshot.exists() || roomSnapshot.data().hostId !== actor.uid
            || hostSnapshot.data().role !== 'HOST' || hostSnapshot.data().status !== 'ACTIVE') {
            throw new BillRepositoryError('permission-denied');
          }

          const room = roomSnapshot.data();
          if (room.calculationVersion === 1) {
            if (room.billRequestId !== command.requestId || room.totalBillVnd !== command.totalBillVnd
              || (room.receiptEvidencePath ?? undefined) !== command.receiptEvidencePath) {
              throw new BillRepositoryError('already-exists');
            }
            return { kind: 'published' as const, requestId: command.requestId };
          }

          if (room.status !== 'COMPLETED' || room.reconciliationStatus !== 'FINALIZED'
            || !(room.endedAt instanceof Timestamp)) {
            throw new BillRepositoryError('room-not-finalized');
          }
          if (!detailSnapshot.exists() || !(detailSnapshot.data().expiresAt instanceof Timestamp)) {
            throw new BillRepositoryError('host-payment-details-missing');
          }
          if (!Number.isSafeInteger(room.participantCount) || rosterMemberUids.length !== room.participantCount) {
            throw new BillRepositoryError('room-member-count-mismatch');
          }

          const members = frozenMembers;
          if (!members.some(member => member.uid === actor.uid)) throw new BillRepositoryError('permission-denied');
          const allocation = command.shareOverrides?.length
            ? calculateBillSharesWithOverrides(command.totalBillVnd, members, command.shareOverrides)
            : calculateDefaultBillShares(command.totalBillVnd, members);
          const result = makePublishedBill(command.roomId, command.requestId, command.totalBillVnd, allocation.shares, command.receiptEvidencePath);
          const sortedUids = result.shares.map(share => share.uid).sort((a, b) => a.localeCompare(b));
          const expectedUids = [...rosterMemberUids].sort((a, b) => a.localeCompare(b));
          if (sortedUids.length !== expectedUids.length || sortedUids.some((uid, index) => uid !== expectedUids[index])) {
            throw new BillRepositoryError('room-member-count-mismatch');
          }

          if (preparationSnapshot.exists()) {
            const preparation = preparationSnapshot.data();
            if (preparation.status !== 'PREPARING' || preparation.hostUid !== actor.uid
              || preparation.requestId !== room.billRequestId || preparation.totalBillVnd !== command.totalBillVnd
              || preparation.roomId !== command.roomId || preparation.shareCount !== result.shares.length
              || (room.receiptEvidencePath ?? undefined) !== command.receiptEvidencePath
              || preparation.sumShareVnd !== result.sumShareVnd || !Array.isArray(preparation.shareUids)
              || preparation.shareUids.length !== sortedUids.length
              || preparation.shareUids.some((uid: unknown, index: number) => uid !== sortedUids[index])) {
              throw new BillRepositoryError('bill-share-data-incomplete');
            }
            return {
              kind: 'preparing' as const,
              requestId: preparation.requestId,
              result: makePublishedBill(command.roomId, preparation.requestId, command.totalBillVnd, allocation.shares, command.receiptEvidencePath),
            };
          }

          if (room.calculationVersion != null || room.billRequestId != null || room.totalBillVnd != null
            || room.billShareCount != null) throw new BillRepositoryError('bill-preparation-incomplete');
          transaction.update(roomRef, {
            totalBillVnd: command.totalBillVnd,
            billRequestId: command.requestId,
            billShareCount: result.shares.length,
            billPreparationStartedAt: serverTimestamp(),
            ...(command.receiptEvidencePath ? { receiptEvidencePath: command.receiptEvidencePath } : {}),
          });
          transaction.set(preparationRef, {
            version: 1,
            requestId: command.requestId,
            roomId: command.roomId,
            hostUid: actor.uid,
            totalBillVnd: command.totalBillVnd,
            calculationVersion: 1,
            shareCount: result.shares.length,
            shareUids: sortedUids,
            sumShareVnd: result.sumShareVnd,
            status: 'PREPARING',
            createdAt: serverTimestamp(),
          });
          return { kind: 'preparing' as const, requestId: command.requestId, result };
        });

        if (prepared.kind === 'published') return readCommittedBill(prepared.requestId, command.totalBillVnd);
        const requestId = prepared.requestId;

        for (let offset = 0; offset < prepared.result.shares.length; offset += 8) {
          const chunk = prepared.result.shares.slice(offset, offset + 8);
          await runTransaction(dependencies.firestore, async transaction => {
            const [roomSnapshot, hostSnapshot, detailSnapshot, preparationSnapshot, savedSnapshots] = await Promise.all([
              transaction.get(roomRef),
              transaction.get(hostRef),
              transaction.get(detailRef),
              transaction.get(preparationRef),
              Promise.all(chunk.map(share => transaction.get(shareRef(share.uid)))),
            ]);
            if (!roomSnapshot.exists()) throw new BillRepositoryError('not-found');
            if (!preparationSnapshot.exists()) throw new BillRepositoryError('bill-preparation-incomplete');
            if (!hostSnapshot.exists() || roomSnapshot.data().hostId !== actor.uid
              || hostSnapshot.data().role !== 'HOST' || hostSnapshot.data().status !== 'ACTIVE') {
              throw new BillRepositoryError('permission-denied');
            }
            if (!detailSnapshot.exists() || !(detailSnapshot.data().expiresAt instanceof Timestamp)) {
              throw new BillRepositoryError('host-payment-details-missing');
            }
            const room = roomSnapshot.data();
            const preparation = preparationSnapshot.data();
            if (room.status !== 'COMPLETED' || room.reconciliationStatus !== 'FINALIZED') {
              throw new BillRepositoryError('room-not-finalized');
            }
            if (room.billRequestId !== requestId || room.calculationVersion != null || preparation.status !== 'PREPARING'
              || preparation.requestId !== requestId || preparation.hostUid !== actor.uid) {
              throw new BillRepositoryError('bill-preparation-incomplete');
            }
            for (let index = 0; index < chunk.length; index += 1) {
              const share = chunk[index];
              const savedShare = savedSnapshots[index];
              if (savedShare.exists()) {
                const saved = savedShare.data();
                if (saved.uid !== share.uid || saved.shareVnd !== share.shareVnd || saved.requestId !== requestId) {
                  throw new BillRepositoryError('bill-share-data-incomplete');
                }
              } else {
                transaction.set(shareRef(share.uid), {
                  uid: share.uid,
                  shareVnd: share.shareVnd,
                  requestId,
                  updatedAt: serverTimestamp(),
                });
              }
            }
          });
        }

        const finalized = await runTransaction(dependencies.firestore, async transaction => {
          const [roomSnapshot, hostSnapshot, detailSnapshot, preparationSnapshot] = await Promise.all([
            transaction.get(roomRef), transaction.get(hostRef), transaction.get(detailRef),
            transaction.get(preparationRef),
          ]);
          if (!roomSnapshot.exists()) throw new BillRepositoryError('not-found');
          if (!preparationSnapshot.exists()) throw new BillRepositoryError('bill-preparation-incomplete');
          if (!hostSnapshot.exists() || roomSnapshot.data().hostId !== actor.uid
            || hostSnapshot.data().role !== 'HOST' || hostSnapshot.data().status !== 'ACTIVE') {
            throw new BillRepositoryError('permission-denied');
          }
          if (!detailSnapshot.exists() || !(detailSnapshot.data().expiresAt instanceof Timestamp)) {
            throw new BillRepositoryError('host-payment-details-missing');
          }
          const room = roomSnapshot.data();
          const preparation = preparationSnapshot.data();
          if (room.calculationVersion === 1) {
            // Rules chỉ mở đọc receipt sau publication; lần publish đầu tạo receipt mà không đọc trước.
            const receiptSnapshot = await transaction.get(receiptRef(requestId));
            if (room.billRequestId !== requestId || !receiptSnapshot.exists() || receiptSnapshot.id !== requestId) {
              throw new BillRepositoryError('already-exists');
            }
            return { kind: 'published' as const, requestId };
          }
          if (room.status !== 'COMPLETED' || room.reconciliationStatus !== 'FINALIZED') {
            throw new BillRepositoryError('room-not-finalized');
          }
          if (room.billRequestId !== requestId || room.totalBillVnd !== command.totalBillVnd
            || room.billShareCount !== prepared.result.shares.length || room.calculationVersion != null
            || preparation.status !== 'PREPARING' || preparation.requestId !== requestId
            || preparation.hostUid !== actor.uid) {
            throw new BillRepositoryError('bill-preparation-incomplete');
          }
          transaction.update(roomRef, {
            calculationVersion: 1,
            billPublishedAt: serverTimestamp(),
          });
          transaction.update(preparationRef, {
            status: 'PUBLISHED',
            publishedAt: serverTimestamp(),
          });
          transaction.set(receiptRef(requestId), {
            version: 1,
            requestId,
            roomId: command.roomId,
            hostUid: actor.uid,
            totalBillVnd: command.totalBillVnd,
            calculationVersion: 1,
            shareCount: prepared.result.shares.length,
            shareUids: prepared.result.shares.map(share => share.uid).sort(),
            sumShareVnd: prepared.result.sumShareVnd,
            ...(command.receiptEvidencePath ? { receiptEvidencePath: command.receiptEvidencePath } : {}),
            createdAt: serverTimestamp(),
          });
          return { kind: 'result' as const, result: prepared.result };
        });
        return finalized.kind === 'published'
          ? readCommittedBill(finalized.requestId, command.totalBillVnd)
          : finalized.result;
      } catch (error) { throw mapBillRepositoryError(error); }
    },


    /** Đọc bill và shares hiện hành từ server sau khi đã công bố. */
    async readPublished(roomId: string): Promise<PublishedBill | null> {
      const actor = dependencies.auth.currentUser;
      if (!actor) throw new BillRepositoryError('unauthenticated');
      if (!BILL_REQUEST_ID_PATTERN.test(roomId)) throw new BillRepositoryError('invalid-argument');
      try {
        const roomRef = doc(dependencies.firestore, 'rooms', roomId);
        const roomSnapshot = await getDocFromServer(roomRef);
        if (!roomSnapshot.exists()) throw new BillRepositoryError('not-found');
        const room = roomSnapshot.data();
        if (room.calculationVersion !== 1 || typeof room.billRequestId !== 'string'
          || !Number.isSafeInteger(room.totalBillVnd)) return null;
        const requestId = typeof room.billOverrideRequestId === 'string' ? room.billOverrideRequestId : room.billRequestId;
        const sharesRef = typeof room.billOverrideRequestId === 'string'
          ? collection(dependencies.firestore, 'rooms', roomId, 'billOverrides', requestId, 'shares')
          : collection(dependencies.firestore, 'rooms', roomId, 'billShares');
        const sharesSnapshot = await getDocsFromServer(sharesRef);
        const shares = parseBillShares(sharesSnapshot.docs.map(item => item.data()));
        if (shares.length !== room.billShareCount) throw new BillRepositoryError('failed-precondition');
        const evidencePath = room.receiptEvidencePath;
        if (evidencePath != null && !isValidReceiptEvidencePath(roomId, evidencePath)) {
          throw new BillRepositoryError('failed-precondition');
        }
        return { ...makePublishedBill(roomId, requestId, room.totalBillVnd, shares,
          typeof evidencePath === 'string' ? evidencePath : undefined),
          billRevision: Number.isSafeInteger(room.billRevision) ? room.billRevision : 0,
          billPaidCount: Number.isSafeInteger(room.billPaidCount) ? room.billPaidCount : 0,
          overrideApplied: typeof room.billOverrideRequestId === 'string' };
      } catch (error) { throw mapBillRepositoryError(error); }
    },

  };
}

