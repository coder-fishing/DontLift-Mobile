// Cập nhập realtime các trạng thái payment
import { collection, doc, onSnapshot, type Firestore } from 'firebase/firestore';
import type { BillShare, PublishedBill } from './bill-repository';
import type { PublishedBillState } from './published-bill-state';
import { parseSharePayment } from './payment-status-domain';

export type { PublishedBillState } from './published-bill-state';

/**
 * Theo dõi hóa đơn đã công bố và trạng thái thanh toán realtime.
 * Đồng bộ dữ liệu phòng và phần chia tiền từ Firestore.
 */
export function listenToPublishedBill(
  firestore: Firestore,
  roomId: string,
  onState: (state: PublishedBillState) => void,
): () => void {
  const roomRef = doc(firestore, 'rooms', roomId);
  let active = true;
  let failed = false;
  let shareGeneration = 0;
  let unsubscribeShares: (() => void) | undefined;
  let blockedShareRequestId: string | null = null;
  let lastPublishedBill: PublishedBill | null = null;

  /** Dừng listener phần chia tiền và vô hiệu hóa callback cũ. */
  const stopShares = () => {
    shareGeneration += 1;
    unsubscribeShares?.();
    unsubscribeShares = undefined;
  };

  /** Xử lý lỗi listener và ngăn dữ liệu cũ tiếp tục cập nhật. */
  const fail = () => {
    if (!active || failed) return;
    failed = true;
    stopShares();
    onState({ kind: 'error' });
  };

  // Theo dõi trạng thái phòng và thông tin hóa đơn.
  const unsubscribeRoom = onSnapshot(
    roomRef,
    { includeMetadataChanges: true },
    snapshot => {
      if (!active || failed) return;

      if (!snapshot.exists()) {
        fail();
        return;
      }

      const room = snapshot.data();
      const defaultRequestId = room.billRequestId;
      const overrideRequestId =
        typeof room.billOverrideRequestId === 'string'
          ? room.billOverrideRequestId
          : null;

      const requestId = overrideRequestId ?? defaultRequestId;
      const billPaidCount =
        room.billPaidCount === undefined ? 0 : room.billPaidCount;

      // Kiểm tra hóa đơn đã được công bố hợp lệ hay chưa.
      const published =
        room.calculationVersion === 1
        && typeof requestId === 'string'
        && Number.isSafeInteger(room.totalBillVnd)
        && Number.isSafeInteger(room.billShareCount);

      if (!published) {
        stopShares();
        onState(
          snapshot.metadata.fromCache
            ? { kind: 'loading' }
            : { kind: 'unpublished' },
        );
        return;
      }

      // Không coi dữ liệu cache hoặc ghi chưa commit là dữ liệu live.
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {
        stopShares();
        onState({ kind: 'cached', bill: null });
        return;
      }

      // Chặn đọc phiên bản hóa đơn đã bị thu hồi quyền truy cập.
      if (blockedShareRequestId === requestId) {
        onState({ kind: 'error', bill: lastPublishedBill });
        return;
      }

      if (blockedShareRequestId !== null) {
        blockedShareRequestId = null;
      }

      unsubscribeShares?.();
      const generation = ++shareGeneration;

      // Chọn phần chia tiền gốc hoặc phiên bản đã điều chỉnh.
      const sharesPath = overrideRequestId
        ? collection(
            firestore,
            'rooms',
            roomId,
            'billOverrides',
            overrideRequestId,
            'shares',
          )
        : collection(firestore, 'rooms', roomId, 'billShares');

      // Theo dõi realtime phần tiền và trạng thái thanh toán từng thành viên.
      unsubscribeShares = onSnapshot(
        sharesPath,
        { includeMetadataChanges: true },
        sharesSnapshot => {
          if (!active || failed || generation !== shareGeneration) return;

          // Đọc và kiểm tra trạng thái thanh toán của từng thành viên.
          const payments = sharesSnapshot.docs.map(shareDoc =>
            parseSharePayment(shareDoc.data()),
          );

          if (payments.some(payment => payment === null)) {
            if (
              sharesSnapshot.metadata.hasPendingWrites
              || sharesSnapshot.metadata.fromCache
            ) {
              onState({ kind: 'cached', bill: null });
            } else {
              fail();
            }
            return;
          }

          const shares: BillShare[] = sharesSnapshot.docs.map(
            (shareDoc, index) => ({
              uid: shareDoc.id,
              shareVnd: shareDoc.data().shareVnd,
              ...payments[index],
            }),
          );

          // Kiểm tra số lượng phần chia và tổng số người đã thanh toán.
          if (
            !Number.isSafeInteger(billPaidCount)
            || billPaidCount < 0
            || shares.length !== room.billShareCount
            || shares.some(
              share =>
                !Number.isSafeInteger(share.shareVnd)
                || share.shareVnd < 0,
            )
          ) {
            if (!sharesSnapshot.metadata.fromCache) {
              fail();
            } else {
              onState({ kind: 'cached', bill: null });
            }
            return;
          }

          // Chờ hai listener đồng bộ bộ đếm và trạng thái thanh toán.
          if (
            shares.filter(
              share => share.paymentStatus === 'MARKED_AS_PAID',
            ).length !== billPaidCount
          ) {
            onState({ kind: 'cached', bill: null });
            return;
          }

          // Tổng hợp hóa đơn từ thông tin phòng và phần chia tiền.
          const sumShareVnd = shares.reduce(
            (sum, share) => sum + share.shareVnd,
            0,
          );

          const bill: PublishedBill = {
            version: 1,
            requestId,
            roomId,
            totalBillVnd: room.totalBillVnd,
            calculationVersion: 1,
            shares: shares.sort((a, b) => a.uid.localeCompare(b.uid)),
            sumShareVnd,
            billRevision: Number.isSafeInteger(room.billRevision)
              ? room.billRevision
              : 0,
            billPaidCount,
            overrideApplied: overrideRequestId !== null,
            ...(typeof room.receiptEvidencePath === 'string'
              ? { receiptEvidencePath: room.receiptEvidencePath }
              : {}),
          };

          // Đảm bảo tổng phần chia bằng tổng tiền hóa đơn.
          if (sumShareVnd !== bill.totalBillVnd) {
            if (sharesSnapshot.metadata.fromCache) {
              onState({ kind: 'cached', bill: null });
            } else {
              fail();
            }
            return;
          }

          // Chỉ công bố trạng thái live khi dữ liệu đã đồng bộ từ server.
          lastPublishedBill = bill;
          onState(
            sharesSnapshot.metadata.fromCache
            || sharesSnapshot.metadata.hasPendingWrites
              ? { kind: 'cached', bill }
              : { kind: 'published', bill },
          );
        },
        error => {
          if (generation !== shareGeneration) return;

          const code =
            typeof error === 'object'
            && error !== null
            && 'code' in error
              ? String(error.code).replace(/^firestore\//, '')
              : '';

          // Chặn phiên bản cũ khi quyền đọc bị thu hồi.
          if (code === 'permission-denied') {
            blockedShareRequestId = requestId;
            stopShares();
            onState({ kind: 'error', bill: lastPublishedBill });
            return;
          }

          fail();
        },
      );
    },
    fail,
  );

  /** Hủy toàn bộ listener khi rời màn hình hoặc phòng. */
  return () => {
    active = false;
    stopShares();
    unsubscribeRoom();
  };
}
