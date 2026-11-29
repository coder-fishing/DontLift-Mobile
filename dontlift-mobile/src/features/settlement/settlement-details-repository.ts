
import {
  doc,
  getDocFromServer,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  Timestamp,
  type Firestore,
} from 'firebase/firestore';

/**
 * Dữ liệu đầu vào khi Host lưu thông tin tài khoản nhận tiền.
 */
export type SettlementDetailsInput = {
  roomId: string;
  bankId: string;
  accountNumber: string;
  accountName: string;
};

/**
 * Thông tin tài khoản đã được lưu trên Firestore.
 * Bao gồm phiên bản dữ liệu, thời gian cập nhật và hết hạn.
 */
export type SettlementDetails = SettlementDetailsInput & {
  version: 1;
  updatedAtUtcMs: number | null;
  expiresAtUtcMs: number;
};

export type SettlementDetailsState =
  | { kind: 'loading' | 'unavailable' | 'error' }
  | { kind: 'ready'; details: SettlementDetails };

export type SettlementDetailsErrorCode =
  | 'unauthenticated'
  | 'invalid-argument'
  | 'not-found'
  | 'failed-precondition'
  | 'permission-denied'
  | 'unavailable';

/**
 * Chuẩn hóa lỗi để tầng UI xử lý thống nhất.
 */
export class SettlementDetailsError extends Error {
  constructor(
    readonly code: SettlementDetailsErrorCode,
    readonly firebaseCode?: string,
  ) {
    super(code);
    this.name = 'SettlementDetailsError';
  }
}

// Chỉ chấp nhận roomId theo định dạng UUID v4.
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

// Giới hạn độ dài các trường thông tin ngân hàng.
const FIELD_LIMITS = {
  bankId: 32,
  accountNumber: 64,
  accountName: 100,
} as const;

/**
 * Chuyển lỗi Firebase hoặc lỗi không xác định
 * thành SettlementDetailsError.
 * Giữ lại mã lỗi Firebase gốc để hỗ trợ debug.
 */
function mapError(error: unknown): never {
  if (error instanceof SettlementDetailsError) throw error;

  const firebaseCode =
    typeof error === 'object' &&
    error !== null &&
    'code' in error
      ? String((error as { code: unknown }).code)
      : undefined;

  const code = firebaseCode
    ?.replace(/^firestore\//, '')
    .replace(/^auth\//, '');

  const mapped: SettlementDetailsErrorCode =
    code === 'unauthenticated' ? 'unauthenticated'
    : code === 'invalid-argument' ? 'invalid-argument'
    : code === 'not-found' ? 'not-found'
    : code === 'failed-precondition' ? 'failed-precondition'
    : code === 'permission-denied' ? 'permission-denied'
    : 'unavailable';

  throw new SettlementDetailsError(mapped, firebaseCode);
}

/**
 * Chuẩn hóa và kiểm tra dữ liệu trước khi lưu.
 * @throws SettlementDetailsError nếu dữ liệu không hợp lệ.
 */
function cleanInput(
  input: SettlementDetailsInput,
): SettlementDetailsInput {
  const cleaned = {
    roomId: input.roomId.trim(),
    bankId: input.bankId.trim(),
    accountNumber: input.accountNumber.trim(),
    accountName: input.accountName.trim(),
  };

  if (
    !UUID_V4.test(cleaned.roomId)
    || !cleaned.bankId
    || cleaned.bankId.length > FIELD_LIMITS.bankId
    || !cleaned.accountNumber
    || cleaned.accountNumber.length > FIELD_LIMITS.accountNumber
    || !cleaned.accountName
    || cleaned.accountName.length > FIELD_LIMITS.accountName
  ) {
    throw new SettlementDetailsError('invalid-argument');
  }

  return cleaned;
}

/**
 * Chuyển dữ liệu Firestore thành SettlementDetails.
 * Kiểm tra các trường bắt buộc trước khi chuyển đổi.
 * Timestamp được chuyển sang milliseconds để UI sử dụng.
 * @returns SettlementDetails hoặc null nếu dữ liệu không hợp lệ.
 */
function toDetails(
  roomId: string,
  data: Record<string, unknown>,
): SettlementDetails | null {
  if (
    typeof data.bankId !== 'string'
    || typeof data.accountNumber !== 'string'
    || typeof data.accountName !== 'string'
    || !(data.expiresAt instanceof Timestamp)
  ) {
    return null;
  }

  return {
    version: 1,
    roomId,
    bankId: data.bankId,
    accountNumber: data.accountNumber,
    accountName: data.accountName,
    updatedAtUtcMs:
      data.updatedAt instanceof Timestamp
        ? data.updatedAt.toMillis()
        : null,
    expiresAtUtcMs: data.expiresAt.toMillis(),
  };
}

/**
 * Tạo repository quản lý thông tin tài khoản nhận thanh toán.
 *
 * Cung cấp ba thao tác:
 * - listen(): Theo dõi dữ liệu realtime.
 * - read(): Đọc dữ liệu trực tiếp từ Firestore server.
 * - save(): Host lưu hoặc cập nhật thông tin tài khoản.
 *
 * @param dependencies Firestore và trạng thái xác thực hiện tại.
 */
export function createSettlementDetailsRepository(dependencies: {
  firestore: Firestore;
  auth: { currentUser: { uid: string } | null };
}) {
  // Tham chiếu đến document phòng.
  const roomRef = (roomId: string) =>
    doc(dependencies.firestore, 'rooms', roomId);

  // Tham chiếu đến document thành viên trong phòng.
  const memberRef = (roomId: string, uid: string) =>
    doc(dependencies.firestore, 'rooms', roomId, 'members', uid);

  // Mỗi phòng sử dụng một document lưu thông tin nhận tiền hiện tại.
  const detailsRef = (roomId: string) =>
    doc(
      dependencies.firestore,
      'rooms',
      roomId,
      'settlementDetails',
      'current',
    );

  return {
    /**
     * Lắng nghe thay đổi thông tin tài khoản theo thời gian thực.
     *
     * Luồng:
     * 1. Kiểm tra đăng nhập và roomId.
     * 2. Thông báo trạng thái loading.
     * 3. Đăng ký Firestore onSnapshot.
     * 4. Chờ snapshot được xác nhận từ server.
     * 5. Chuyển dữ liệu thành ready hoặc unavailable.
     *
     * Không sử dụng snapshot từ cache hoặc có pending writes
     * để tránh hiển thị dữ liệu chưa được server xác nhận.
     *
     * @returns Hàm unsubscribe để hủy listener.
     */
    listen(
      roomId: string,
      onState: (state: SettlementDetailsState) => void,
    ): () => void {
      if (
        !dependencies.auth.currentUser
        || !UUID_V4.test(roomId)
      ) {
        onState({ kind: 'unavailable' });
        return () => undefined;
      }

      onState({ kind: 'loading' });

      return onSnapshot(
        detailsRef(roomId),
        { includeMetadataChanges: true },
        snapshot => {
          // Chỉ chấp nhận dữ liệu đã đồng bộ với server.
          if (
            snapshot.metadata.fromCache
            || snapshot.metadata.hasPendingWrites
          ) {
            onState({ kind: 'loading' });
            return;
          }

          // Document không tồn tại hoặc sai cấu trúc sẽ trả unavailable.
          const details = snapshot.exists()
            ? toDetails(roomId, snapshot.data())
            : null;

          onState(
            details
              ? { kind: 'ready', details }
              : { kind: 'unavailable' },
          );
        },
        () => onState({ kind: 'error' }),
      );
    },

    /**
     * Đọc thông tin tài khoản một lần từ Firestore server.
     * Không sử dụng cache để đảm bảo lấy dữ liệu từ server.
     * @returns Thông tin tài khoản hoặc null nếu không có dữ liệu hợp lệ.
     * @throws SettlementDetailsError nếu chưa đăng nhập,
     * roomId không hợp lệ hoặc Firestore gặp lỗi.
     */
    async read(roomId: string): Promise<SettlementDetails | null> {
      const actor = dependencies.auth.currentUser;

      if (!actor) {
        throw new SettlementDetailsError('unauthenticated');
      }

      if (!UUID_V4.test(roomId)) {
        throw new SettlementDetailsError('invalid-argument');
      }

      try {
        const snapshot = await getDocFromServer(detailsRef(roomId));

        return snapshot.exists()
          ? toDetails(roomId, snapshot.data())
          : null;
      } catch (error) {
        return mapError(error);
      }
    },

    /**
     * Lưu hoặc cập nhật thông tin tài khoản nhận tiền của Host.
     */
    async save(
      input: SettlementDetailsInput,
    ): Promise<{
      version: 1;
      roomId: string;
      expiresAtUtcMs: number;
    }> {
      const actor = dependencies.auth.currentUser;

      if (!actor) {
        throw new SettlementDetailsError('unauthenticated');
      }

      const cleaned = cleanInput(input);

      const hostRef = memberRef(cleaned.roomId, actor.uid);
      const detailsDocument = detailsRef(cleaned.roomId);

      try {
        const expiresAt = await runTransaction(
          dependencies.firestore,
          async transaction => {
            // Đọc phòng và thông tin thành viên trong transaction.
            const [room, host] = await Promise.all([
              transaction.get(roomRef(cleaned.roomId)),
              transaction.get(hostRef),
            ]);

            // Không thể lưu nếu phòng không tồn tại.
            if (!room.exists()) {
              throw new SettlementDetailsError('not-found');
            }

            const roomData = room.data();

            // Chỉ cho phép lưu sau khi phòng đã kết thúc
            // và quá trình đối soát hóa đơn đã hoàn tất.
            if (
              roomData.status !== 'COMPLETED'
              || roomData.reconciliationStatus !== 'FINALIZED'
              || !(roomData.endedAt instanceof Timestamp)
            ) {
              throw new SettlementDetailsError('failed-precondition');
            }

            // Chỉ Host hiện tại, có membership ACTIVE,
            // mới được lưu hoặc cập nhật tài khoản nhận tiền.
            if (
              roomData.hostId !== actor.uid
              || !host.exists()
              || host.data().role !== 'HOST'
              || host.data().status !== 'ACTIVE'
            ) {
              throw new SettlementDetailsError('permission-denied');
            }

            const end = roomData.endedAt as Timestamp;

            // Hạn sử dụng = thời điểm kết thúc phòng + 30 ngày.
            // Giữ nguyên nanoseconds để khớp phép tính trong Rules.
            const expiry = new Timestamp(
              end.seconds + 30 * 24 * 60 * 60,
              end.nanoseconds,
            );

            // Ghi đè thông tin tài khoản hiện tại của phòng.
            // updatedAt sử dụng thời gian do Firestore server cung cấp.
            transaction.set(detailsDocument, {
              bankId: cleaned.bankId,
              accountNumber: cleaned.accountNumber,
              accountName: cleaned.accountName,
              updatedAt: serverTimestamp(),
              expiresAt: expiry,
            });

            return expiry;
          },
        );

        return {
          version: 1,
          roomId: cleaned.roomId,
          expiresAtUtcMs: expiresAt.toMillis(),
        };
      } catch (error) {
        return mapError(error);
      }
    },
  };
}
