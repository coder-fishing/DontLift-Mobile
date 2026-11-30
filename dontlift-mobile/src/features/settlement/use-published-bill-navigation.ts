import { useEffect, useRef } from 'react';
import type { ScreenId } from '../../types';
import { billPublicationKey, shouldOpenPublishedBillForMember } from './published-bill-navigation';
import type { PublishedBillState } from './published-bill-state';

/** Tự mở bill của phòng hiện tại cho Member đang ở màn hình tổng kết. */
export function usePublishedBillNavigation({
  state,
  roomId,
  role,
  currentScreen,
  onOpenBill,
}: {
  state: PublishedBillState;
  roomId: string | undefined;
  role: 'HOST' | 'MEMBER' | undefined;
  currentScreen: ScreenId;
  onOpenBill: () => void;
}) {
  const openedPublications = useRef(new Set<string>());

  useEffect(() => {
    // Chỉ dùng bill đã công bố của phòng đang xem để điều hướng.
    if (state.kind !== 'published' || state.bill.roomId !== roomId) return;
    if (!shouldOpenPublishedBillForMember(state, role, currentScreen, openedPublications.current)) return;

    // Đánh dấu trước khi chuyển màn hình để nút Quay lại đưa Member về trang tổng kết.
    openedPublications.current.add(billPublicationKey(state.bill));
    onOpenBill();
  }, [state, roomId, role, currentScreen, onOpenBill]);
}
