import { BillAllocationError, type BillShareOverride } from './bill-allocation';
import {
  BillRepositoryError,
  type BillErrorCode,
  type BillShare,
  type PublishedBill,
} from './bill-repository-contract';
import { parseSharePayment } from './payment-status-domain';

export const BILL_REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const RECEIPT_FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/i;

/** Kiểm tra chứng từ chỉ trỏ tới một file hợp lệ trong đúng phòng. */
export function isValidReceiptEvidencePath(roomId: string, path: unknown): path is string {
  if (typeof path !== 'string') return false;
  const prefix = `rooms/${roomId}/billEvidence/`;
  const fileName = path.startsWith(prefix) ? path.slice(prefix.length) : '';
  return RECEIPT_FILE_PATTERN.test(fileName) && !fileName.includes('/');
}

/** Chuẩn hóa lỗi Firestore và lỗi tính bill thành lỗi nghiệp vụ của repository. */
export function mapBillRepositoryError(error: unknown): BillRepositoryError {
  if (error instanceof BillRepositoryError) return error;
  if (error instanceof BillAllocationError) return new BillRepositoryError(error.code);
  const rawCode = typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : '';
  const code = rawCode.replace(/^firestore\//, '');
  if (['unauthenticated', 'invalid-argument', 'not-found', 'permission-denied', 'failed-precondition', 'already-exists'].includes(code)) {
    return new BillRepositoryError(code as BillErrorCode);
  }
  return new BillRepositoryError('unavailable');
}

/** Đọc phần chia đã lưu, kiểm tra trạng thái payment và sắp xếp theo UID ổn định. */
export function parseBillShares(data: readonly Record<string, unknown>[]): BillShare[] {
  const shares = data.map(item => {
    const payment = parseSharePayment(item);
    if (payment === null) throw new BillRepositoryError('failed-precondition');
    return { uid: typeof item.uid === 'string' ? item.uid : '', shareVnd: item.shareVnd, ...payment };
  });
  if (shares.some(share => !share.uid || !Number.isSafeInteger(share.shareVnd) || Number(share.shareVnd) < 0)
    || new Set(shares.map(share => share.uid)).size !== shares.length) {
    throw new BillRepositoryError('failed-precondition');
  }
  return shares.map(share => ({ ...share, shareVnd: Number(share.shareVnd) }))
    .sort((left, right) => left.uid.localeCompare(right.uid));
}

/** Dựng PublishedBill và xác nhận tổng phần chia khớp tổng hóa đơn. */
export function makePublishedBill(
  roomId: string,
  requestId: string,
  totalBillVnd: number,
  shares: BillShare[],
  receiptEvidencePath?: string,
): PublishedBill {
  const sumShareVnd = shares.reduce((sum, share) => sum + share.shareVnd, 0);
  if (!Number.isSafeInteger(sumShareVnd) || sumShareVnd !== totalBillVnd) {
    throw new BillRepositoryError('failed-precondition');
  }
  return {
    version: 1,
    requestId,
    roomId,
    totalBillVnd,
    calculationVersion: 1,
    shares,
    sumShareVnd,
    billPaidCount: shares.filter(share => share.paymentStatus === 'MARKED_AS_PAID').length,
    ...(receiptEvidencePath ? { receiptEvidencePath } : {}),
  };
}

/** So sánh payload override đã lưu để retry không nhận nhầm request khác. */
export function matchBillOverrides(value: unknown, expected: readonly BillShareOverride[]): boolean {
  if (!Array.isArray(value) || value.length !== expected.length) return false;
  return value.every((item: unknown, index: number) => {
    if (typeof item !== 'object' || item === null) return false;
    const saved = item as Record<string, unknown>;
    const wanted = expected[index];
    return saved.uid === wanted.uid && saved.type === wanted.type && saved.value === wanted.value;
  });
}

