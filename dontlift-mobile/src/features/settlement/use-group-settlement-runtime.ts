import { useEffect, useMemo, useState } from 'react';
import type { Auth } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { RoomLobbySnapshot } from '../rooms/room-listener';
import { createBillRepository } from './bill-repository';
import { createPaymentStatusRepository } from './payment-status-repository';
import { acceptsBillProgress } from './payment-status-domain';
import { listenToPublishedBill, type PublishedBillState } from './published-bill-listener';
import { selectPublishedBillState } from './published-bill-state';
import { createSettlementDetailsRepository, type SettlementDetailsState } from './settlement-details-repository';
import { useGroupBillActions } from './use-group-bill-actions';

type BillRepository = ReturnType<typeof createBillRepository>;
type SettlementDetailsRepository = ReturnType<typeof createSettlementDetailsRepository>;

/**
 * Gom state, listener và thao tác thanh toán của một phòng Group đã hoàn tất.
 * Hook này để màn hình gốc chỉ cần nhận dữ liệu settlement và nối vào giao diện.
 */
export function useGroupSettlementRuntime({
  firestore,
  auth,
  snapshot,
  uid,
  isOnline,
  isPaymentScreenActive,
  billRepository,
  settlementDetailsRepository,
}: {
  firestore: Firestore;
  auth: Auth;
  snapshot: RoomLobbySnapshot | null;
  uid: string;
  isOnline: boolean;
  isPaymentScreenActive: boolean;
  billRepository: BillRepository;
  settlementDetailsRepository: SettlementDetailsRepository;
}) {
  // Lưu trạng thái bill và chi tiết chuyển khoản đang được giao diện sử dụng.
  const [publishedBillState, setPublishedBillState] = useState<PublishedBillState>({ kind: 'loading' });
  const [paymentDetailsState, setPaymentDetailsState] = useState<SettlementDetailsState>({ kind: 'loading' });
  const [paymentDetailsRevision, setPaymentDetailsRevision] = useState(0);
  const [billListenerRevision, setBillListenerRevision] = useState(0);

  // Tạo repository xác nhận thanh toán theo phiên Firestore và tài khoản hiện tại.
  const paymentStatusRepository = useMemo(() => createPaymentStatusRepository({ firestore, auth }), [firestore, auth]);

  // Gom các thao tác công bố bill, cập nhật phần chia và xác nhận thanh toán.
  const billActions = useGroupBillActions({
    snapshot,
    uid,
    isOnline,
    repository: billRepository,
    paymentRepository: paymentStatusRepository,
    publishedBillState,
    setPublishedBillState,
    setListenerRevision: setBillListenerRevision,
  });

  const roomId = snapshot?.roomId;
  const reconciliationStatus = snapshot?.reconciliationStatus;
  const ownMemberStatus = snapshot?.members.find(member => member.uid === uid)?.status;

  // Theo dõi bill realtime và bỏ qua dữ liệu cũ hơn revision đã xác nhận.
  useEffect(() => {
    if (!roomId || reconciliationStatus !== 'FINALIZED') {
      // Reset ngay để không giữ bill của phòng trước khi điều kiện theo dõi thay đổi.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPublishedBillState({ kind: 'loading' });
      return undefined;
    }

    // Hiển thị trạng thái chờ trước khi đăng ký listener cho phòng hiện tại.
    setPublishedBillState({ kind: 'loading' });
    return listenToPublishedBill(firestore, roomId, state => {
      if (billActions.activeBillRoomId.current !== roomId) return;
      if (state.kind === 'published') {
        const revision = state.bill.billRevision ?? 0;
        const latest = billActions.latestBillRevision.current;
        if (!acceptsBillProgress(state.bill, latest)) return;
        billActions.latestBillRevision.current = { roomId, revision, paidCount: state.bill.billPaidCount ?? 0 };
      }
      setPublishedBillState(state);
    });
  }, [roomId, reconciliationStatus, firestore, billListenerRevision,
    billActions.activeBillRoomId, billActions.latestBillRevision]);

  // Chỉ nghe thông tin chuyển khoản khi người dùng đang ở màn hình VietQR.
  useEffect(() => {
    if (!isPaymentScreenActive) return undefined;

    // Xóa dữ liệu cũ trước khi tải chi tiết cho lần vào màn hình này.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPaymentDetailsState({ kind: 'loading' });
    if (!roomId || reconciliationStatus !== 'FINALIZED'
      || !ownMemberStatus || !['ACTIVE', 'EARLY_EXIT'].includes(ownMemberStatus)) return undefined;

    let active = true;
    const stop = settlementDetailsRepository.listen(roomId, state => {
      if (active) setPaymentDetailsState(state);
    });
    return () => {
      active = false;
      stop();
    };
  }, [isPaymentScreenActive, roomId, reconciliationStatus, ownMemberStatus,
    settlementDetailsRepository, paymentDetailsRevision]);

  // Làm mới cả thông tin chuyển khoản lẫn trạng thái bill khi người dùng yêu cầu.
  const refreshSettlement = () => {
    setPaymentDetailsState({ kind: 'loading' });
    setPaymentDetailsRevision(revision => revision + 1);
    setBillListenerRevision(revision => revision + 1);
  };

  // Chỉ đưa bill thuộc phòng hiện tại ra giao diện, kể cả khi có kết quả cũ.
  const billScreenState = selectPublishedBillState(publishedBillState, billActions.committedBill, snapshot?.roomId);

  return { billActions, billScreenState, publishedBillState, paymentDetailsState, refreshSettlement };
}
