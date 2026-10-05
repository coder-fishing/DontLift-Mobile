import { createAuthSessionController } from '../src/features/auth/auth-session-controller';

function setup() {
  const user = { uid: 'test-user', email: 'test@example.com', displayName: 'Test' };
  const profile = { ...user, isPremium: false, createdAtUtcMs: 1 };
  const auth = {
    getCurrentUser: jest.fn(() => user),
    signIn: jest.fn(async () => user),
    signOut: jest.fn(async () => {}),
    sendPasswordResetEmail: jest.fn(async (_email: string) => {}),
  };
  const profiles = { get: jest.fn(async () => profile), upsert: jest.fn(async () => {}) };
  const remote = { get: jest.fn(async () => profile) };
  const controller = createAuthSessionController(auth, profiles, remote);
  return { controller, auth, profiles, remote };
}

test.each(['', '   ', 'invalid', 'a@b', 'a b@example.com'])('email không hợp lệ %s không gửi yêu cầu', async email => {
  const { controller, auth } = setup();
  await expect(controller.requestPasswordReset(email)).resolves.toMatchObject({ kind: 'failed', reason: 'invalid-email' });
  expect(auth.sendPasswordResetEmail).not.toHaveBeenCalled();
});

test('trim email nhưng giữ chữ hoa; không đụng phiên hoặc hồ sơ', async () => {
  const { controller, auth, profiles, remote } = setup();
  const listener = jest.fn();
  controller.subscribe(listener);
  listener.mockClear();
  const before = controller.getState();
  await expect(controller.requestPasswordReset('  Test@Example.com  ')).resolves.toMatchObject({ kind: 'accepted' });
  expect(auth.sendPasswordResetEmail).toHaveBeenCalledWith('Test@Example.com');
  expect(controller.getState()).toBe(before);
  expect(listener).not.toHaveBeenCalled();
  expect(auth.signIn).not.toHaveBeenCalled();
  expect(auth.signOut).not.toHaveBeenCalled();
  expect(profiles.get).not.toHaveBeenCalled();
  expect(profiles.upsert).not.toHaveBeenCalled();
  expect(remote.get).not.toHaveBeenCalled();
});

test('thành công và user-not-found có cùng phản hồi chung', async () => {
  const { controller, auth } = setup();
  const accepted = await controller.requestPasswordReset('test@example.com');
  auth.sendPasswordResetEmail.mockRejectedValueOnce({ code: 'auth/user-not-found' });
  expect(await controller.requestPasswordReset('missing@example.com')).toEqual(accepted);
  expect(accepted).toEqual({ kind: 'accepted', message: 'Nếu email này đã được đăng ký, bạn sẽ nhận được hướng dẫn đặt lại mật khẩu. Hãy kiểm tra cả thư mục spam.' });
});

test.each([
  ['auth/invalid-email', 'invalid-email'],
  ['auth/network-request-failed', 'network'],
  ['auth/too-many-requests', 'too-many-requests'],
  ['auth/internal-error', 'unavailable'],
  [undefined, 'unavailable'],
])('ánh xạ lỗi %s mà không trả lỗi thô', async (code, reason) => {
  const { controller, auth } = setup();
  auth.sendPasswordResetEmail.mockRejectedValueOnce({ code, message: 'private@example.com token=secret' });
  const result = await controller.requestPasswordReset('test@example.com');
  expect(result).toMatchObject({ kind: 'failed', reason });
  expect(JSON.stringify(result)).not.toMatch(/private|secret/);
});

test('yêu cầu reset không làm mất hiệu lực đăng nhập đang chờ', async () => {
  const { controller, auth } = setup();
  let resolve!: () => void;
  auth.signIn.mockImplementationOnce(() => new Promise(done => { resolve = () => done(auth.getCurrentUser()); }));
  const signingIn = controller.signIn('test@example.com', 'password');
  await controller.requestPasswordReset('test@example.com');
  resolve();
  await expect(signingIn).resolves.toMatchObject({ kind: 'authenticated' });
});
