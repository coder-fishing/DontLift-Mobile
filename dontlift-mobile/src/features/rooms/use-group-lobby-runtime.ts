import { useCallback, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import * as Crypto from 'expo-crypto';
import type { ScreenId } from '../../types';
import type { RegistrationProfile } from '../auth/auth-controller';
import type { createGroupHistoryRepository, GroupActionableSession } from '../history/group-history-repository';
import { useGroupLobbyDashboard } from '../history/use-group-lobby-dashboard';
import type { createLobbyLeaveRepository } from './lobby-leave-repository';
import type { RoomLobbyState } from './room-listener';
import type { createRoomRepository, CreatedRoom, JoinedRoom } from './room-repository';
import { useRoomEntry } from './use-room-entry';
import { useRoomLobbyMembership } from './use-room-lobby-membership';
import { useRoomStart } from './use-room-start';

/** Quản lý phòng ở sảnh group: tạo, tham gia, bắt đầu, rời phòng và mở lại phiên cần xử lý. */
export function useGroupLobbyRuntime({
  profile, roomRepository, lobbyLeaveRepository, groupHistoryRepository,
  currentScreen, setCurrentScreen, setGroupHistoryInitialRoomId,
}: {
  profile: Pick<RegistrationProfile, 'uid' | 'displayName' | 'isPremium'>;
  roomRepository: ReturnType<typeof createRoomRepository>;
  lobbyLeaveRepository: ReturnType<typeof createLobbyLeaveRepository>;
  groupHistoryRepository: ReturnType<typeof createGroupHistoryRepository>;
  currentScreen: ScreenId;
  setCurrentScreen: Dispatch<SetStateAction<ScreenId>>;
  setGroupHistoryInitialRoomId: Dispatch<SetStateAction<string | undefined>>;
}) {
  // Giữ thông tin phòng để các màn hình và listener cùng dùng một trạng thái.
  const [createdRoom, setCreatedRoom] = useState<CreatedRoom | null>(null);
  const restoredGroupRoomId = useRef<string | null>(null);
  const [joinedRoom, setJoinedRoom] = useState<JoinedRoom | null>(null);
  const [roomLobbyState, setRoomLobbyState] = useState<RoomLobbyState | null>(null);
  const pendingGroupActionDestination = useRef<{ roomId: string; action: GroupActionableSession['action'] } | null>(null);

  // Chặn bắt đầu phòng trong lúc đang rời phòng hoặc xóa thành viên.
  const leavingLobby = useRef(false);
  const kickingLobby = useRef(false);
  const lobbyActionBusyRefs = useMemo(() => ({ leaving: leavingLobby, removing: kickingLobby }), []);

  // Tạo hoặc tham gia bằng PIN. Ưu tiên phòng vừa tham gia khi chọn phòng để hiển thị.
  const roomEntry = useRoomEntry({
    repository: roomRepository,
    displayName: profile.displayName,
    setCurrentScreen,
    setCreatedRoom,
    setJoinedRoom,
    restoredRoomId: restoredGroupRoomId,
    createRequestId: Crypto.randomUUID,
  });
  const lobbyRoom = joinedRoom ?? createdRoom;
  const roomStart = useRoomStart(roomRepository, lobbyRoom?.roomId, () => leavingLobby.current || kickingLobby.current);
  const lobbyMembership = useRoomLobbyMembership({
    roomId: lobbyRoom?.roomId,
    roomState: roomLobbyState,
    uid: profile.uid,
    isStartingRoom: roomStart.isStartingRoom,
    repository: lobbyLeaveRepository,
    busyRefs: lobbyActionBusyRefs,
    // Khi rời phòng thành công, dọn trạng thái và lệnh chờ trước khi về sảnh.
    onLeft: roomId => {
      setCreatedRoom(current => current?.roomId === roomId ? null : current);
      setJoinedRoom(current => current?.roomId === roomId ? null : current);
      setRoomLobbyState(null);
      lobbyMembership.clearRemoveError();
      roomEntry.clearPendingRoomCommands();
      roomStart.clearPendingStart();
      setCurrentScreen('05-group-lobby');
    },
  });
  // Chỉ tải lịch sử và các phiên cần xử lý ở sảnh khi chưa mở phòng.
  const lobbyDashboard = useGroupLobbyDashboard({
    repository: groupHistoryRepository,
    uid: profile.uid,
    isPremium: profile.isPremium,
    shouldLoad: currentScreen === '05-group-lobby' && !lobbyRoom,
  });

  const { loadActionableSessions, setActionableErrorMessage } = lobbyDashboard;

  // Đọc lại trạng thái trước khi mở phiên để tránh dùng dữ liệu cũ từ danh sách.
  const openActionableGroupSession = useCallback(async (selected: GroupActionableSession) => {
    setActionableErrorMessage(undefined);
    pendingGroupActionDestination.current = null;
    try {
      const current = await groupHistoryRepository.readActionableSession(profile.uid, selected.roomId);
      if (!current) throw new Error('This session no longer needs attention. The list has been refreshed.');
      const room = await roomRepository.loadMemberRoom(selected.roomId,
        current.action === 'RESUME_SESSION' ? 'ACTIVE' : 'COMPLETED');
      if (current.action === 'AWAITING_CONFIRMATION') {
        setGroupHistoryInitialRoomId(current.roomId);
        setCurrentScreen('15-group-history');
        return;
      }
      // Để màn hình gốc chuyển tiếp sau khi tải được trạng thái phòng.
      pendingGroupActionDestination.current = { roomId: current.roomId, action: current.action };
      restoredGroupRoomId.current = current.roomId;
      setRoomLobbyState(null);
      setJoinedRoom(null);
      setCreatedRoom(room);
      setCurrentScreen('05-group-lobby');
    } catch (error) {
      const message = error instanceof Error && error.message.startsWith('This session')
        ? error.message : 'Could not open this session. It may have changed or your membership may no longer be active.';
      setActionableErrorMessage(message);
      void loadActionableSessions();
    }
  }, [groupHistoryRepository, loadActionableSessions, setActionableErrorMessage, profile.uid,
    roomRepository, setCurrentScreen, setGroupHistoryInitialRoomId]);

  return {
    roomEntry, roomStart, lobbyMembership, lobbyDashboard, openActionableGroupSession,
    joinedRoom, lobbyRoom, roomLobbyState, restoredGroupRoomId, pendingGroupActionDestination,
    setCreatedRoom, setJoinedRoom, setRoomLobbyState,
  };
}
