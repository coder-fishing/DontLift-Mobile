import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { BillShareOverride } from './bill-allocation';
import type { SharePaymentFields } from './payment-status-domain';

/** Kiểu dữ liệu và lỗi dùng chung cho các thao tác bill của một phòng. */
export type BillRepositoryDependencies = { firestore: Firestore; auth: Auth; createId?: () => string };

export type CalculateBillCommand = {
  version: 1;
  requestId: string;
  roomId: string;
  totalBillVnd: number;
  /** Tùy chọn phần trăm chia ban đầu; bỏ trống thì chia theo điểm phòng. */
  shareOverrides?: BillShareOverride[];
  /** Đường dẫn riêng tư của ảnh chứng từ Host đã duyệt. */
  receiptEvidencePath?: string;
};

export type ApplyBillOverridesCommand = {
  version: 1;
  requestId: string;
  roomId: string;
  expectedRevision: number;
  overrides: BillShareOverride[];
};

export type BillShare = { uid: string; shareVnd: number } & SharePaymentFields;

export type PublishedBill = {
  version: 1;
  requestId: string;
  roomId: string;
  totalBillVnd: number;
  calculationVersion: 1;
  shares: BillShare[];
  sumShareVnd: number;
  billRevision?: number;
  billPaidCount?: number;
  overrideApplied?: boolean;
  receiptEvidencePath?: string;
};

export type BillErrorCode =
  | 'unauthenticated'
  | 'invalid-argument'
  | 'not-found'
  | 'permission-denied'
  | 'failed-precondition'
  | 'room-not-finalized'
  | 'host-payment-details-missing'
  | 'room-member-count-mismatch'
  | 'room-member-inactive'
  | 'bill-preparation-incomplete'
  | 'bill-share-data-incomplete'
  | 'too-many-room-members'
  | 'unavailable'
  | 'already-exists';

/** Lỗi chuẩn hóa để UI xử lý thống nhất các thao tác bill. */
export class BillRepositoryError extends Error {
  constructor(readonly code: BillErrorCode) {
    super(code);
    this.name = 'BillRepositoryError';
  }
}

