
import {
  doc,
  getDocFromServer,
  runTransaction,
  serverTimestamp,
  Timestamp,
  type Firestore,
} from 'firebase/firestore';

/** Dữ liệu yêu cầu Host xác nhận thành viên đã thanh toán. */
export type MarkPaymentCommand = {
  version: 1;
  requestId: string;
  roomId: string;
  memberUid: string;
  targetStatus: 'MARKED_AS_PAID';
  publicationRequestId: string;
  expectedRevision: number;
};

/** Kết quả xác nhận thanh toán, gồm người xác nhận, số tiền và thời gian. */
export type MarkedPayment = MarkPaymentCommand & {
  actorUid: string;
  shareVnd: number;
  paidAtUtcMs: number | null;
};

/** Các mã lỗi nghiệp vụ khi xác nhận thanh toán. */
type PaymentErrorCode =
  | 'unauthenticated'
  | 'permission-denied'
  | 'invalid-argument'
  | 'not-found'
  | 'failed-precondition'
  | 'already-exists'
  | 'unavailable';

export class PaymentStatusError extends Error {
  constructor(readonly code: PaymentErrorCode) {
    super(code);
    this.name = 'PaymentStatusError';
  }
}

/** Biểu thức kiểm tra UUID phiên bản 4. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Xử lý request đã được xác nhận trước đó.
 * Trả về kết quả cũ nếu dữ liệu khớp, tránh ghi nhận thanh toán hai lần.
 */
function replay(
  data: Record<string, unknown>,
  command: MarkPaymentCommand,
  actorUid: string,
): MarkedPayment {
  if (
    data.version !== 1
    || data.requestId !== command.requestId
    || data.roomId !== command.roomId
    || data.actorUid !== actorUid
    || data.memberUid !== command.memberUid
    || data.targetStatus !== command.targetStatus
    || data.publicationRequestId !== command.publicationRequestId
    || data.expectedRevision !== command.expectedRevision
  ) {
    throw new PaymentStatusError('already-exists');
  }

  if (
    !Number.isSafeInteger(data.shareVnd)
    || Number(data.shareVnd) <= 0
    || !(data.paidAt instanceof Timestamp)
  ) {
    throw new PaymentStatusError('failed-precondition');
  }

  return {
    ...command,
    actorUid,
    shareVnd: Number(data.shareVnd),
    paidAtUtcMs: data.paidAt.toMillis(),
  };
}

/** Tạo repository xác nhận thanh toán của thành viên qua Firestore. */
export function createPaymentStatusRepository(dependencies: {
  firestore: Firestore;
  auth: { currentUser: { uid: string } | null };
}) {
  return {
    /**
     * Host đánh dấu một thành viên đã thanh toán.
     * Kiểm tra quyền Host, trạng thái hóa đơn và chống xác nhận trùng.
     * Cập nhật dữ liệu bằng Firestore Transaction.
     */
    async markPaid(
      command: MarkPaymentCommand,
      isOnline: boolean,
    ): Promise<MarkedPayment> {
      const actor = dependencies.auth.currentUser;
      if (!actor) throw new PaymentStatusError('unauthenticated');

      // Kiểm tra dữ liệu yêu cầu và trạng thái kết nối.
      if (
        command.version !== 1
        || !UUID.test(command.requestId)
        || !UUID.test(command.roomId)
        || !UUID.test(command.publicationRequestId)
        || typeof command.memberUid !== 'string'
        || !/^[^/]{1,128}$/.test(command.memberUid)
        || command.targetStatus !== 'MARKED_AS_PAID'
        || !Number.isSafeInteger(command.expectedRevision)
        || command.expectedRevision < 0
      ) {
        throw new PaymentStatusError('invalid-argument');
      }

      if (!isOnline) throw new PaymentStatusError('unavailable');

      // Tham chiếu phòng, thành viên và bản ghi xác nhận thanh toán.
      const roomRef = doc(
        dependencies.firestore,
        'rooms',
        command.roomId,
      );

      const memberRef = (uid: string) =>
        doc(dependencies.firestore, 'rooms', command.roomId, 'members', uid);

      const receiptRef = doc(
        dependencies.firestore,
        'rooms',
        command.roomId,
        'billPaymentCommands',
        command.requestId,
      );

      try {
        const result = await runTransaction(
          dependencies.firestore,
          async tx => {
            const [roomSnapshot, host, receipt] = await Promise.all([
              tx.get(roomRef),
              tx.get(memberRef(actor.uid)),
              tx.get(receiptRef),
            ]);

            if (!roomSnapshot.exists()) {
              throw new PaymentStatusError('not-found');
            }

            const room = roomSnapshot.data();

            // Chỉ Host đang hoạt động mới được xác nhận thanh toán.
            if (
              !host.exists()
              || room.hostId !== actor.uid
              || host.data().role !== 'HOST'
              || host.data().status !== 'ACTIVE'
            ) {
              throw new PaymentStatusError('permission-denied');
            }

            // Request đã xử lý thì trả kết quả cũ, không tăng bộ đếm.
            if (receipt.exists()) {
              return replay(receipt.data(), command, actor.uid);
            }

            const publication =
              room.billOverrideRequestId ?? room.billRequestId;
            const count = room.billPaidCount ?? 0;

            // Chỉ xác nhận khi phòng hoàn thành và hóa đơn đã chốt.
            if (
              room.status !== 'COMPLETED'
              || room.reconciliationStatus !== 'FINALIZED'
              || room.calculationVersion !== 1
              || publication !== command.publicationRequestId
              || (room.billRevision ?? 0) !== command.expectedRevision
              || !Number.isSafeInteger(count)
              || count < 0
              || !Number.isSafeInteger(room.billShareCount)
              || count >= room.billShareCount
            ) {
              throw new PaymentStatusError('failed-precondition');
            }

            // Xác định phần chia tiền gốc hoặc phần đã điều chỉnh.
            const shareRef =
              typeof room.billOverrideRequestId === 'string'
                ? doc(
                    dependencies.firestore,
                    'rooms',
                    command.roomId,
                    'billOverrides',
                    publication,
                    'shares',
                    command.memberUid,
                  )
                : doc(
                    dependencies.firestore,
                    'rooms',
                    command.roomId,
                    'billShares',
                    command.memberUid,
                  );

            const [share, member, details] = await Promise.all([
              tx.get(shareRef),
              tx.get(memberRef(command.memberUid)),
              tx.get(
                doc(
                  dependencies.firestore,
                  'rooms',
                  command.roomId,
                  'settlementDetails',
                  'current',
                ),
              ),
            ]);

            if (!share.exists()) {
              throw new PaymentStatusError('not-found');
            }

            const data = share.data();

            // Kiểm tra thành viên, thông tin thanh toán và trạng thái chưa trả.
            if (
              !member.exists()
              || !['ACTIVE', 'EARLY_EXIT'].includes(member.data().status)
              || !details.exists()
              || !(details.data().expiresAt instanceof Timestamp)
              || data.uid !== command.memberUid
              || data.requestId !== publication
              || !Number.isSafeInteger(data.shareVnd)
              || data.shareVnd <= 0
              || (data.paymentStatus ?? 'UNPAID') !== 'UNPAID'
            ) {
              throw new PaymentStatusError('failed-precondition');
            }

            // Đánh dấu đã thanh toán và ghi nhận người xác nhận.
            tx.update(shareRef, {
              paymentStatus: command.targetStatus,
              paidAt: serverTimestamp(),
              paidBy: actor.uid,
              paymentRequestId: command.requestId,
            });

            // Tăng số thành viên đã thanh toán.
            tx.update(roomRef, {
              billPaidCount: count + 1,
              lastPaymentRequestId: command.requestId,
            });

            // Lưu receipt để chống xử lý trùng request.
            tx.set(receiptRef, {
              ...command,
              actorUid: actor.uid,
              shareVnd: data.shareVnd,
              paidAt: serverTimestamp(),
            });

            return {
              ...command,
              actorUid: actor.uid,
              shareVnd: data.shareVnd,
              paidAtUtcMs: null,
            } satisfies MarkedPayment;
          },
        );

        if (result.paidAtUtcMs !== null) return result;

        // Đọc lại thời gian xác nhận từ server sau khi commit.
        // Nếu đọc thất bại, vẫn giữ kết quả xác nhận thành công.
        try {
          const receipt = await getDocFromServer(receiptRef);
          return receipt.exists()
            ? replay(receipt.data(), command, actor.uid)
            : result;
        } catch {
          return result;
        }
      } catch (error) {
        if (error instanceof PaymentStatusError) throw error;

        // Chuẩn hóa lỗi Firestore thành mã lỗi nghiệp vụ.
        const code =
          typeof error === 'object'
          && error !== null
          && 'code' in error
            ? String(error.code).replace(/^firestore\//, '')
            : '';

        const known: PaymentErrorCode[] = [
          'unauthenticated',
          'permission-denied',
          'invalid-argument',
          'not-found',
          'failed-precondition',
          'already-exists',
        ];

        throw new PaymentStatusError(
          known.includes(code as PaymentErrorCode)
            ? code as PaymentErrorCode
            : 'unavailable',
        );
      }
    },
  };
}
