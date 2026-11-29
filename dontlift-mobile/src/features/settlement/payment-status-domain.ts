
import { Timestamp } from 'firebase/firestore';

/** Các trường lưu trạng thái thanh toán của thành viên. */
export type SharePaymentFields = {
  paymentStatus?: 'UNPAID' | 'MARKED_AS_PAID';
  paidAtUtcMs?: number | null;
  paidBy?: string;
  paymentRequestId?: string;
};

/**
 * Đọc và kiểm tra trạng thái thanh toán từ dữ liệu Firestore.
 * - UNPAID: Chưa đánh dấu thanh toán, không có thông tin thanh toán.
 * - MARKED_AS_PAID: Đã đánh dấu thanh toán, yêu cầu đầy đủ thông tin.
 * - null: Dữ liệu không hợp lệ.
 */
export function parseSharePayment(
  data: Record<string, unknown>,
): SharePaymentFields | null {
  const status = data.paymentStatus ?? 'UNPAID';

  if (status === 'UNPAID') {
    return data.paidAt == null
      && data.paidBy == null
      && data.paymentRequestId == null
      ? {}
      : null;
  }

  if (
    status !== 'MARKED_AS_PAID'
    || !(data.paidAt instanceof Timestamp)
    || typeof data.paidBy !== 'string'
    || !data.paidBy
    || typeof data.paymentRequestId !== 'string'
    || !data.paymentRequestId
  ) return null;

  return {
    paymentStatus: status,
    paidAtUtcMs: data.paidAt.toMillis(),
    paidBy: data.paidBy,
    paymentRequestId: data.paymentRequestId,
  };
}

/**
 * Ngăn dữ liệu hóa đơn cũ ghi đè tiến độ thanh toán mới.
 * - Khác phòng: Chấp nhận.
 * - Revision mới hơn: Chấp nhận.
 * - Cùng revision: Chỉ chấp nhận nếu số lượt đã thanh toán không giảm.
 */
export function acceptsBillProgress(
  candidate: {
    roomId: string;
    billRevision?: number;
    billPaidCount?: number;
  },
  observed: {
    roomId: string | null;
    revision: number;
    paidCount: number;
  },
): boolean {
  if (candidate.roomId !== observed.roomId) return true;

  const revision = candidate.billRevision ?? 0;

  return revision > observed.revision
    || (
      revision === observed.revision
      && (candidate.billPaidCount ?? 0) >= observed.paidCount
    );
}
