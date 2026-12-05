  import type { Auth, User } from 'firebase/auth';
  import {
    doc, getDocFromServer, runTransaction, serverTimestamp,
    Timestamp, type Firestore,
  } from 'firebase/firestore';
  import type * as SQLite from 'expo-sqlite';
  import { getRandomBytes } from 'expo-crypto';
  import { encodeRoomInvitation } from './room-invite-contract';
  import { premiumIsActive, readPremiumExpiry } from '../premium/premium-entitlement';
  export { persistEarlyExitProjection, persistRoomLobbyProjection, persistTerminalRoomProjection, restoreCachedActiveRoom } from './room-lobby-projection';
  import { mapRoomCreateError, RoomCreateError, type RoomCreateStage } from './room-create-error';
  export { RoomCreateError } from './room-create-error';

  type RoomJoinErrorCode = 'unauthenticated' | 'invalid-argument' | 'not-found' | 'failed-precondition' | 'unavailable' | 'already-exists' | 'rejected' | 'unknown';

  type RoomStartErrorCode = 'unauthenticated' | 'invalid-argument' | 'not-found' | 'failed-precondition' | 'unavailable' | 'rejected' | 'unknown';

  export class RoomStartError extends Error {
    constructor(public readonly code: RoomStartErrorCode, public readonly firebaseCode?: string) {
      super(code);
      this.name = 'RoomStartError';
    }
  }

  export type RoomStartCommand = { version: 1; roomId: string; requestId: string };
  export type StartedRoom = { version: 1; roomId: string; requestId: string; status: 'ACTIVE'; startedAtUtcMs: number | null };

  export class RoomJoinError extends Error {
    constructor(public readonly code: RoomJoinErrorCode, public readonly firebaseCode?: string) {
      super(code);
      this.name = 'RoomJoinError';
    }
  }

  export type CreatedRoom = {
    roomId: string;
    pin: string;
    invitation: string;
    hostUid: string;
    hostDisplayName: string;
    createdAt: string | null;
    localCacheSaved: boolean;
  };

  export type RoomCreateCommand = { requestId: string; roomId: string; pin: string };
  export type JoinedRoom = {
    roomId: string;
    pin: string;
    invitation: string;
    hostUid: string;
    status: 'WAITING';
    participantCount: number;
    roomCreatedAt: string | null;
    roomUpdatedAt: string | null;
    joinedAt: string | null;
    alreadyMember: boolean;
    localCacheSaved: boolean;
  };

  type RoomCreateDependencies = {
    firestore: Firestore;
    auth: Auth;
    database: Promise<SQLite.SQLiteDatabase>;
    randomUUID: () => string;
    randomPin?: () => string;
  };

  type RoomJoinCommand = { requestId: string; pin: string };

  function mapJoinError(error: unknown): RoomJoinError {
    if (error instanceof RoomJoinError) return error;
    const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code.replace(/^firestore\//, '') : '';
    if (code === 'unauthenticated') return new RoomJoinError('unauthenticated', code);
    if (['unavailable', 'deadline-exceeded', 'network-request-failed'].includes(code)) return new RoomJoinError('unavailable', code);
    if (code === 'permission-denied') return new RoomJoinError('rejected', code);
    if (code === 'already-exists') return new RoomJoinError('already-exists', code);
    return new RoomJoinError('unknown');
  }

  function mapRoomStartError(error: unknown): RoomStartError {
    if (error instanceof RoomStartError) return error;
    const code = typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string'
      ? error.code.replace(/^firestore\//, '') : '';
    if (code === 'unauthenticated') return new RoomStartError('unauthenticated', code);
    if (['unavailable', 'deadline-exceeded', 'network-request-failed'].includes(code)) return new RoomStartError('unavailable', code);
    if (code === 'not-found') return new RoomStartError('not-found', code);
    if (code === 'failed-precondition') return new RoomStartError('failed-precondition', code);
    if (code === 'permission-denied') return new RoomStartError('rejected', code);
    return new RoomStartError('unknown', code || undefined);
  }

  export function roomStartErrorMessage(error: unknown): string {
    if (!(error instanceof RoomStartError)) return 'Could not start the session. Please try again.';
    switch (error.code) {
      case 'unauthenticated': return 'Your session has expired. Sign in again and retry.';
      case 'invalid-argument': return 'Invalid session start request.';
      case 'not-found': return 'Room not found.';
      case 'failed-precondition': return 'This room has already started or is no longer waiting.';
      case 'unavailable': return 'No connection. The session has not started. Reconnect and retry.';
      case 'rejected': return 'Could not start the session. Check that you are still the host of this waiting room.';
      default: return 'Could not start the session. Please try again.';
    }
  }

  export function roomJoinErrorMessage(error: unknown): string {
    if (!(error instanceof RoomJoinError)) return 'Could not join the room. Please try again.';
    switch (error.code) {
      case 'unauthenticated': return 'Your session has expired. Sign in again and retry.';
      case 'invalid-argument': return 'Invalid room PIN. Check the PIN and try again.';
      case 'not-found': return 'No waiting room found with this PIN. Check the PIN and try again.';
      case 'failed-precondition': return 'This room is no longer accepting members.';
      case 'unavailable': return 'No connection. Your PIN is saved so you can retry.';
      case 'rejected': return 'Could not join. The room may be full or no longer waiting.';
      case 'already-exists': return 'This request was used with another PIN. Enter the room PIN again.';
      default: return 'Could not join the room. Please try again.';
    }
  }

  function getServerMonthStart(serverTimeMs: number): Timestamp {
    // Chuyển sang giờ Việt Nam trước khi lấy ngày đầu tháng; Rules vẫn tự xác minh theo request.time.
    const local = new Date(serverTimeMs + 7 * 60 * 60 * 1000);
    return Timestamp.fromMillis(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - 7 * 60 * 60 * 1000);
  }

  function defaultRandomPin(): string {
    // expo-crypto lấy byte ngẫu nhiên bảo mật từ hệ điều hành, không lấy từ ID/serial thiết bị.
    // Đổi thành PIN 8 chữ số và loại phần dư để phân bố đều; vẫn có thể trùng PIN đã giữ trên Firestore.
    const limit = Math.floor(0x1_0000_0000 / 100_000_000) * 100_000_000;
    while (true) {
      const bytes = getRandomBytes(4);
      const value = bytes[0] * 0x1000000 + bytes[1] * 0x10000 + bytes[2] * 0x100 + bytes[3];
      if (value < limit) return String(value % 100_000_000).padStart(8, '0');
    }
  }

  async function withProbeDeadline<T>(operation: () => Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        operation(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new RoomCreateError('unavailable', 'clock-write')), 10_000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async function saveRoomProjection(
    database: SQLite.SQLiteDatabase,
    room: CreatedRoom,
  ): Promise<void> {
    if (room.createdAt === null) throw new Error('room-server-timestamp-pending');
    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync(
        `INSERT OR REPLACE INTO rooms (room_id, host_uid, pin, status, created_at, updated_at)
        VALUES (?, ?, ?, 'WAITING', ?, ?)`,
        room.roomId, room.hostUid, room.pin, room.createdAt, room.createdAt,
      );
      await transaction.runAsync(
        `INSERT OR REPLACE INTO room_members (room_id, uid, display_name, role, status, joined_at)
        VALUES (?, ?, ?, 'HOST', 'ACTIVE', ?)`,
        room.roomId, room.hostUid, room.hostDisplayName, room.createdAt,
      );
    });
  }

  async function saveJoinedRoomProjection(database: SQLite.SQLiteDatabase, room: JoinedRoom, uid: string, displayName: string): Promise<void> {
    if (room.roomCreatedAt === null || room.roomUpdatedAt === null || room.joinedAt === null) {
      throw new Error('room-server-timestamp-pending');
    }
    await database.withExclusiveTransactionAsync(async (transaction) => {
      await transaction.runAsync(
        `INSERT OR REPLACE INTO rooms (room_id, host_uid, pin, status, created_at, updated_at)
        VALUES (?, ?, ?, 'WAITING', ?, ?)`,
        room.roomId, room.hostUid, room.pin, room.roomCreatedAt, room.roomUpdatedAt,
      );
      await transaction.runAsync(
        `INSERT OR REPLACE INTO room_members (room_id, uid, display_name, role, status, joined_at)
        VALUES (?, ?, ?, 'MEMBER', 'ACTIVE', ?)`,
        room.roomId, uid, displayName, room.joinedAt,
      );
    });
  }

  async function ensureGroupRoomIndex(firestore: Firestore, auth: Auth, uid: string, roomId: string): Promise<void> {
    if (auth.currentUser?.uid !== uid) throw new RoomJoinError('unauthenticated');
    const roomRef = doc(firestore, 'rooms', roomId);
    const memberRef = doc(firestore, 'rooms', roomId, 'members', uid);
    const indexRef = doc(firestore, 'users', uid, 'groupRooms', roomId);
    await runTransaction(firestore, async transaction => {
      if (auth.currentUser?.uid !== uid) throw new RoomJoinError('unauthenticated');
      const [room, member, index] = await Promise.all([
        transaction.get(roomRef), transaction.get(memberRef), transaction.get(indexRef),
      ]);
      if (!room.exists() || !member.exists() || !['ACTIVE', 'EARLY_EXIT'].includes(String(member.data().status)) || index.exists()) return;
      const joinedAt = member.data().joinedAt;
      if (!(joinedAt instanceof Timestamp)) throw new RoomJoinError('unavailable');
      transaction.set(indexRef, { roomId, joinedAt });
    });
  }
  
  /**
 * ROOM REPOSITORY
 *
 * Quản lý vòng đời ban đầu của phòng Group.
 *
 * LUỒNG CHÍNH:
 *
 * 1. createCommand()
 *    - Sinh roomId, requestId và PIN.
 *
 * 2. createRoom()
 *    - Kiểm tra Auth và giới hạn tạo phòng.
 *    - Kiểm tra quyền Premium.
 *    - Tạo phòng WAITING trên Firestore.
 *    - Tạo Host membership.
 *    - Lưu PIN và cache SQLite.
 *
 * 3. joinRoomByPin()
 *    - Tìm phòng bằng PIN.
 *    - Kiểm tra phòng đang WAITING.
 *    - Tạo Member membership.
 *    - Cập nhật participantCount.
 *
 * 4. startRoom()
 *    - Kiểm tra quyền Host.
 *    - Chuyển WAITING -> ACTIVE.
 *    - Ghi startedAt và hostHeartbeatAt.
 *    - Khởi tạo activeMemberCount.
 *
 * 5. loadMemberRoom()
 *    - Tải lại phòng ACTIVE hoặc COMPLETED
 *      đã FINALIZED.
 *
 * LƯU Ý:
 * - Không trực tiếp theo dõi cảm biến.
 * - Không ghi nhận vi phạm nhấc điện thoại.
 * - Không xử lý End Session hoặc Vote End.
 */

  export function createRoomRepository(dependencies: RoomCreateDependencies) {
    return {
      async loadMemberRoom(roomId: string, expectedStatus: 'ACTIVE' | 'COMPLETED'): Promise<CreatedRoom> {
        const actor = dependencies.auth.currentUser;
        if (!actor) throw new RoomJoinError('unauthenticated');
        if (!/^[0-9a-f-]{36}$/i.test(roomId)) throw new RoomJoinError('invalid-argument');
        const [roomSnapshot, memberSnapshot] = await Promise.all([
          getDocFromServer(doc(dependencies.firestore, 'rooms', roomId)),
          getDocFromServer(doc(dependencies.firestore, 'rooms', roomId, 'members', actor.uid)),
        ]);
        if (dependencies.auth.currentUser?.uid !== actor.uid) throw new RoomJoinError('unauthenticated');
        if (!roomSnapshot.exists() || !memberSnapshot.exists()) throw new RoomJoinError('not-found');
        const room = roomSnapshot.data();
        const member = memberSnapshot.data();
        if (!['ACTIVE', 'EARLY_EXIT'].includes(String(member.status))) throw new RoomJoinError('rejected');
        if (room.status !== expectedStatus || (expectedStatus === 'COMPLETED' && room.reconciliationStatus !== 'FINALIZED')) {
          throw new RoomJoinError('failed-precondition');
        }
        if (typeof room.pin !== 'string' || !/^\d{8}$/.test(room.pin) || typeof room.hostId !== 'string') {
          throw new RoomJoinError('failed-precondition');
        }
        return { roomId, pin: room.pin, invitation: encodeRoomInvitation(room.pin), hostUid: room.hostId,
          hostDisplayName: member.role === 'HOST' && typeof member.displayName === 'string' ? member.displayName : 'Group host',
          createdAt: room.createdAt instanceof Timestamp ? room.createdAt.toDate().toISOString() : null,
          localCacheSaved: false };
      },
      startCommand(roomId: string): RoomStartCommand {
        return { version: 1, roomId, requestId: dependencies.randomUUID() };
      },
      createCommand(): RoomCreateCommand {
        return {
          requestId: dependencies.randomUUID(),
          roomId: dependencies.randomUUID(),
          pin: (dependencies.randomPin ?? defaultRandomPin)(),
        };
      },
      async createRoom(hostDisplayName: string, command: RoomCreateCommand): Promise<CreatedRoom> {
        const actor: User | null = dependencies.auth.currentUser;
        if (!actor) throw new RoomCreateError('unauthenticated');
        const firestore = dependencies.firestore;
        const uid = actor.uid;
        const { requestId, roomId, pin } = command;
        if (!/^\d{8}$/.test(pin) || !/^[0-9a-f-]{36}$/i.test(requestId) || !/^[0-9a-f-]{36}$/i.test(roomId)) {
          throw new RoomCreateError('unknown');
        }

        let stage: RoomCreateStage = 'clock-write';
        try {
          // Probe để lấy bucket tháng theo giờ server, tránh phụ thuộc clock/timezone của điện thoại.
          const clockRef = doc(firestore, 'users', uid, 'roomQuotaClock', 'current');
          // Transaction không queue offline. Khi hết hạn, probe trả về muộn cũng không được tiếp tục tạo phòng.
          const clockSnapshot = await withProbeDeadline(async () => {
            await runTransaction(firestore, async transaction => {
              await transaction.get(clockRef);
              transaction.set(clockRef, { checkedAt: serverTimestamp() });
            });
            stage = 'clock-read';
            return getDocFromServer(clockRef);
          });
          const checkedAt = clockSnapshot.data()?.checkedAt;
          if (!(checkedAt instanceof Timestamp)) throw new RoomCreateError('unavailable');
          const bucketStart = getServerMonthStart(checkedAt.toMillis());

          const profileRef = doc(firestore, 'users', uid);
          const usageRef = doc(firestore, 'users', uid, 'usage', 'current');
          const receiptRef = doc(firestore, 'users', uid, 'commandReceipts', requestId);
          const roomRef = doc(firestore, 'rooms', roomId);
          const memberRef = doc(firestore, 'rooms', roomId, 'members', uid);
          const pinRef = doc(firestore, 'roomPins', pin);

          stage = 'transaction';
          const receipt: Record<string, unknown> = await runTransaction(firestore, async (transaction): Promise<Record<string, unknown>> => {
            const [profile, usage, priorReceipt] = await Promise.all([
              transaction.get(profileRef), transaction.get(usageRef), transaction.get(receiptRef),
            ]);
            if (!profile.exists()) throw new RoomCreateError('unauthenticated');
            if (priorReceipt.exists()) {
              const previous = priorReceipt.data();
              if (previous.roomId !== roomId || previous.pin !== pin) throw new RoomCreateError('already-exists');
              return { ...previous, hostDisplayName: profile.data().displayName };
            }

            const usageData = usage.data();
            const existingCount = usageData?.bucketStart instanceof Timestamp
              && usageData.bucketStart.isEqual(bucketStart) ? Number(usageData.count) : 0;
            const nextCount = existingCount + 1;
            const premiumActiveAtServerCheck = premiumIsActive(
              readPremiumExpiry(profile.data().premiumExpiresAt), checkedAt.toMillis(),
            );
            if (!premiumActiveAtServerCheck && nextCount > 7) {
              throw new RoomCreateError('quota-exhausted');
            }

            const timestamp = serverTimestamp();
            transaction.set(roomRef, {
              hostId: uid, pin, status: 'WAITING', participantCount: 1,
              createdAt: timestamp, updatedAt: timestamp, hostHeartbeatAt: timestamp,
              startedAt: null, endedAt: null, lastJoinRequestId: null, lastStartRequestId: null,
            });
            transaction.set(memberRef, {
              displayName: profile.data().displayName || hostDisplayName,
              ...(typeof profile.data().avatarUri === 'string' ? { avatarUri: profile.data().avatarUri } : {}),
              premiumExpiresAt: profile.data().premiumExpiresAt ?? null,
              role: 'HOST', status: 'ACTIVE', penaltyScore: 0, liftCount: 0,
              violationDurationSeconds: 0, joinedAt: timestamp, earlyExitAt: null,
              syncedThroughAt: null, syncAcknowledgedAt: null,
            });
            // Chống trùng mã phòng: Rules chỉ cho tạo mới roomPins/{pin}, cấm ghi đè PIN đã tồn tại.
            // Nếu PIN trùng, toàn bộ transaction bị từ chối; hiện chưa tự sinh PIN khác để thử lại.
            transaction.set(pinRef, { roomId, hostId: uid, createdAt: timestamp });
            transaction.set(usageRef, {
              bucketStart, count: nextCount, lastRequestId: requestId, updatedAt: timestamp,
            });
            const outcome = { version: 1, requestId, roomId, pin, hostId: uid, status: 'WAITING' };
            transaction.set(receiptRef, { ...outcome, createdAt: timestamp });
            return { ...outcome, hostDisplayName: profile.data().displayName };
          });

          const persistedRoomId = typeof receipt.roomId === 'string' ? receipt.roomId : roomId;
          const persistedPin = typeof receipt.pin === 'string' ? receipt.pin : pin;
          let createdAt: string | null = null;
          try {
            const committedRoom = await getDocFromServer(doc(firestore, 'rooms', persistedRoomId));
            const serverCreatedAt = committedRoom.data()?.createdAt;
            if (serverCreatedAt instanceof Timestamp) createdAt = serverCreatedAt.toDate().toISOString();
          } catch {
            // Commit đã thành công; để trống timestamp cho đến khi đọc lại được giá trị từ server.
          }
          const created: CreatedRoom = {
            roomId: persistedRoomId,
            pin: persistedPin,
            invitation: encodeRoomInvitation(persistedPin),
            hostUid: uid,
            hostDisplayName: typeof receipt.hostDisplayName === 'string' ? receipt.hostDisplayName : hostDisplayName,
            createdAt,
            localCacheSaved: false,
          };

          // Indexing is a follow-up write so an undeployed Rules update cannot block room creation.
          await ensureGroupRoomIndex(firestore, dependencies.auth, uid, persistedRoomId).catch(() => undefined);

          let localCacheSaved = false;
          if (createdAt !== null) {
            try {
              await saveRoomProjection(await dependencies.database, created);
              localCacheSaved = true;
            } catch {
              // Cloud transaction đã commit; không biến lỗi cache local thành báo lỗi tạo room.
            }
          }
          return { ...created, localCacheSaved };
        } catch (error) {
          throw mapRoomCreateError(error, stage);
        }
      },
      async startRoom(command: RoomStartCommand): Promise<StartedRoom> {
        const actor = dependencies.auth.currentUser;
        if (!actor) throw new RoomStartError('unauthenticated');
        const uuidV4 = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;
        if (command.version !== 1 || !uuidV4.test(command.roomId) || !uuidV4.test(command.requestId)) {
          throw new RoomStartError('invalid-argument');
        }
        const roomRef = doc(dependencies.firestore, 'rooms', command.roomId);
        const memberRef = doc(dependencies.firestore, 'rooms', command.roomId, 'members', actor.uid);
        try {
          // Transaction online-only: Rules kiểm tra membership Host và giờ server trước khi đổi lifecycle.
          // Tránh xung đột Start và Join cùng lúc: cả hai transaction đọc/ghi cùng roomRef.
          // Nếu Join commit trước, Firestore retry Start để đọc lại participantCount mới.
          const result = await runTransaction(dependencies.firestore, async transaction => {
            const [roomSnapshot, memberSnapshot] = await Promise.all([
              transaction.get(roomRef), transaction.get(memberRef),
            ]);
            if (!roomSnapshot.exists()) throw new RoomStartError('not-found');
            if (!memberSnapshot.exists()) throw new RoomStartError('rejected');
            const room = roomSnapshot.data();
            const member = memberSnapshot.data();
            if (room.hostId !== actor.uid || member.role !== 'HOST' || member.status !== 'ACTIVE') {
              throw new RoomStartError('rejected');
            }
            if (room.status === 'ACTIVE' && room.lastStartRequestId === command.requestId) {
              return { version: 1 as const, roomId: command.roomId, requestId: command.requestId, status: 'ACTIVE' as const };
            }
            if (room.status !== 'WAITING') throw new RoomStartError('failed-precondition');
            // Start chuyển WAITING -> ACTIVE; luồng Join và Rules chỉ nhận người mới khi còn WAITING.
            transaction.update(roomRef, {
              status: 'ACTIVE', startedAt: serverTimestamp(), updatedAt: serverTimestamp(),
              lastStartRequestId: command.requestId,
              hostHeartbeatAt: serverTimestamp(),
              // Chốt mẫu số voter từ roster đã hoàn tất trước khi Host bắt đầu room.
              activeMemberCount: room.participantCount,
            });
            return { version: 1 as const, roomId: command.roomId, requestId: command.requestId, status: 'ACTIVE' as const };
          });
          // Transaction đã commit; lỗi đọc lại chỉ làm timestamp tạm thời chưa xác định.
          let startedAtUtcMs: number | null = null;
          try {
            const committed = await getDocFromServer(roomRef);
            const startedAt = committed.data()?.startedAt;
            if (startedAt instanceof Timestamp) startedAtUtcMs = startedAt.toMillis();
          } catch {
            // Listener/retry có thể bổ sung timestamp sau; không báo transaction đã thất bại.
          }
          return { ...result, startedAtUtcMs };
        } catch (error) {
          throw mapRoomStartError(error);
        }
      },
      async joinRoomByPin(command: RoomJoinCommand): Promise<JoinedRoom> {
        const actor = dependencies.auth.currentUser;
        if (!actor) throw new RoomJoinError('unauthenticated');
        const uid = actor.uid;
        const { pin, requestId } = command;
        if (!/^(?:\d{4}|\d{8})$/.test(pin) || !/^[0-9a-f-]{36}$/i.test(requestId)) throw new RoomJoinError('invalid-argument');

        try {
          const receiptRef = doc(dependencies.firestore, 'users', uid, 'commandReceipts', requestId);
          const reservationRef = doc(dependencies.firestore, 'roomPins', pin);
          // Tránh xung đột Join và Start cùng lúc: nếu Start commit trước, transaction Join
          // đọc lại phòng ACTIVE khi retry và bị chặn bởi điều kiện chỉ cho Join lúc WAITING.
          const outcome = await runTransaction(dependencies.firestore, async (transaction): Promise<{
            roomId: string; hostUid: string; participantCount: number; alreadyMember: boolean;
          }> => {
            const receipt = await transaction.get(receiptRef);
            if (receipt.exists()) {
              const saved = receipt.data();
              if (saved.pin !== pin || typeof saved.roomId !== 'string' || typeof saved.hostId !== 'string') {
                throw new RoomJoinError('already-exists');
              }
              const roomSnapshot = await transaction.get(doc(dependencies.firestore, 'rooms', saved.roomId));
              if (!roomSnapshot.exists()) throw new RoomJoinError('not-found');
              const membership = await transaction.get(doc(dependencies.firestore, 'rooms', saved.roomId, 'members', uid));
              if (!membership.exists()) throw new RoomJoinError('failed-precondition');
              return {
                roomId: saved.roomId,
                hostUid: String(roomSnapshot.data().hostId),
                participantCount: Number(roomSnapshot.data().participantCount),
                alreadyMember: true,
              };
            }

            // Đọc đúng document PIN, tuyệt đối không query/list collection roomPins.
            const reservation = await transaction.get(reservationRef);
            if (!reservation.exists()) throw new RoomJoinError('not-found');
            const roomId = reservation.data().roomId;
            if (typeof roomId !== 'string') throw new RoomJoinError('not-found');
            const roomRef = doc(dependencies.firestore, 'rooms', roomId);
            const memberRef = doc(dependencies.firestore, 'rooms', roomId, 'members', uid);
            const profileRef = doc(dependencies.firestore, 'users', uid);
            const [roomSnapshot, memberSnapshot, profileSnapshot] = await Promise.all([
              transaction.get(roomRef), transaction.get(memberRef), transaction.get(profileRef),
            ]);
            if (!roomSnapshot.exists() || !profileSnapshot.exists()) throw new RoomJoinError('not-found');
            const room = roomSnapshot.data();
            if (room.pin !== pin) throw new RoomJoinError('not-found');
            if (memberSnapshot.exists()) {
              // Thành viên đã có trong roster được nhận diện lại, không tạo thêm membership.
              return { roomId, hostUid: String(room.hostId), participantCount: Number(room.participantCount), alreadyMember: true };
            }
            // Người mới nhập đúng PIN vẫn bị chặn nếu phòng đã Start hoặc đã kết thúc.
            if (room.status !== 'WAITING') throw new RoomJoinError('failed-precondition');
            const hostUid = room.hostId;
            if (typeof hostUid !== 'string') throw new RoomJoinError('not-found');
            const timestamp = serverTimestamp();
            transaction.set(memberRef, {
              displayName: profileSnapshot.data().displayName,
              ...(typeof profileSnapshot.data().avatarUri === 'string' ? { avatarUri: profileSnapshot.data().avatarUri } : {}),
              premiumExpiresAt: profileSnapshot.data().premiumExpiresAt ?? null,
              role: 'MEMBER', status: 'ACTIVE', penaltyScore: 0, liftCount: 0,
              violationDurationSeconds: 0, joinedAt: timestamp, earlyExitAt: null,
              syncedThroughAt: null, syncAcknowledgedAt: null,
            });
            transaction.update(roomRef, {
              participantCount: room.participantCount + 1, updatedAt: timestamp, lastJoinRequestId: requestId,
            });
            const receiptData = {
              version: 1, requestId, roomId, pin, hostId: hostUid, status: 'WAITING', createdAt: timestamp,
            };
            transaction.set(receiptRef, receiptData);
            return { roomId, hostUid, participantCount: room.participantCount + 1, alreadyMember: false };
          });

          const [roomSnapshot, memberSnapshot] = await Promise.all([
            getDocFromServer(doc(dependencies.firestore, 'rooms', outcome.roomId)),
            getDocFromServer(doc(dependencies.firestore, 'rooms', outcome.roomId, 'members', uid)),
          ]);
          const roomData = roomSnapshot.data();
          const memberData = memberSnapshot.data();
          const roomCreatedAt = roomData?.createdAt instanceof Timestamp ? roomData.createdAt.toDate().toISOString() : null;
          const roomUpdatedAt = roomData?.updatedAt instanceof Timestamp ? roomData.updatedAt.toDate().toISOString() : null;
          const joinedAt = memberData?.joinedAt instanceof Timestamp ? memberData.joinedAt.toDate().toISOString() : null;
          const result: JoinedRoom = {
            roomId: outcome.roomId, pin, invitation: encodeRoomInvitation(pin), hostUid: outcome.hostUid,
            status: 'WAITING', participantCount: outcome.participantCount, roomCreatedAt, roomUpdatedAt, joinedAt,
            alreadyMember: outcome.alreadyMember, localCacheSaved: false,
          };
          await ensureGroupRoomIndex(dependencies.firestore, dependencies.auth, uid, outcome.roomId).catch(() => undefined);
          if (roomCreatedAt && roomUpdatedAt && joinedAt) {
            try {
              await saveJoinedRoomProjection(await dependencies.database, result, uid,
                typeof memberData?.displayName === 'string' ? memberData.displayName : '');
              result.localCacheSaved = true;
            } catch {
              // Join cloud đã commit; cache local có thể đồng bộ lại khi mở room sau.
            }
          }
          return result;
        } catch (error) {
          throw mapJoinError(error);
        }
      },
    };
  }
