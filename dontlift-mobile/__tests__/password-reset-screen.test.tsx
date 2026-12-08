import React from 'react';
import { BackHandler } from 'react-native';
import { LoginScreen } from '../src/screens/LoginScreen';
import { PASSWORD_RESET_ACCEPTED_MESSAGE } from '../src/features/auth/auth-session-controller';
import type { PasswordResetResult } from '../src/features/auth/auth-session-controller';

jest.mock('../src/constants/theme', () => {
  const colors = {
    text: '#111111', textSecondary: '#555555', authAccent: '#0055bb', primary: '#0055bb', onPrimary: '#ffffff', error: '#aa0000',
    glassSurface: '#ffffff', glassBorder: '#aaaaaa', glassShadow: '#000000', authFormSurface: '#ffffff',
    inputSurface: '#ffffff', backgroundSelected: '#dddddd',
  };
  return { Colors: { light: colors, dark: colors } };
});

jest.mock('../src/features/auth/firebase-adapters', () => ({
  getConfiguredFirebaseRuntime: jest.fn(() => ({})),
  createFirebaseRegistrationController: jest.fn(() => ({
    resumeProfileCompletion: jest.fn(async () => ({ kind: 'needs-name' })),
  })),
}));

type Node = {
  props: Record<string, unknown>;
  findByProps(props: Record<string, unknown>): Node;
  findAllByProps(props: Record<string, unknown>): Node[];
};
type Rendered = { root: Node; toJSON(): unknown; update(element: React.ReactElement): void; unmount(): void };
const renderer = jest.requireActual('react-test-renderer') as {
  create(element: React.ReactElement): Rendered;
  act(task: () => void | Promise<void>): Promise<void>;
};

const accepted: PasswordResetResult = { kind: 'accepted', message: PASSWORD_RESET_ACCEPTED_MESSAGE };
let screen: Rendered;
let props: React.ComponentProps<typeof LoginScreen>;
const callback = () => props.onPasswordReset as jest.Mock<Promise<PasswordResetResult>, [string]>;
const find = (label: string) => screen.root.findByProps({ accessibilityLabel: label });
const press = async (label: string) => renderer.act(async () => {
  (find(label).props.onPress as () => void)();
  await Promise.resolve();
});
const change = async (label: string, text: string) => renderer.act(() => { (find(label).props.onChangeText as (value: string) => void)(text); });
const text = () => JSON.stringify(screen.toJSON());

function deferred() {
  let resolve!: (result: PasswordResetResult) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<PasswordResetResult>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(async () => {
  props = {
    onAuthenticated: jest.fn(),
    onSignIn: jest.fn(async () => ({ kind: 'failed' as const, message: 'test' })),
    onPasswordReset: jest.fn(async () => accepted),
  };
  await renderer.act(() => { screen = renderer.create(<LoginScreen {...props} />); });
});
afterEach(async () => { await renderer.act(() => screen.unmount()); jest.restoreAllMocks(); });

test('mở reset có email điền sẵn, quay lại giữ email và mật khẩu đăng nhập', async () => {
  await change('Email address', 'Test@example.com');
  await change('Password', 'private-password');
  await press('Quên mật khẩu?');
  expect(find('Email đặt lại mật khẩu').props.value).toBe('Test@example.com');
  expect(text()).not.toContain('private-password');
  await press('Quay lại đăng nhập');
  expect(find('Email address').props.value).toBe('Test@example.com');
  expect(find('Password').props.value).toBe('private-password');
  expect(props.onSignIn).not.toHaveBeenCalled();
});

test('không hiển thị quên mật khẩu ở đăng ký, khôi phục hoặc tài khoản đang đăng nhập', async () => {
  const tabs = screen.root.findAllByProps({ accessibilityRole: 'tab' }).filter(node => typeof node.props.onPress === 'function');
  await renderer.act(async () => { (tabs[1].props.onPress as () => void)(); });
  expect(screen.root.findAllByProps({ accessibilityLabel: 'Quên mật khẩu?' })).toHaveLength(0);
  await renderer.act(() => { screen.update(<LoginScreen {...props} recoveryUser={{ uid: 'a', email: 'a@example.com', displayName: null }} />); });
  expect(screen.root.findAllByProps({ accessibilityLabel: 'Quên mật khẩu?' })).toHaveLength(0);
  await renderer.act(() => { screen.update(<LoginScreen {...props} authenticatedProfile={{ uid: 'a', email: 'a@example.com', displayName: 'A', isPremium: false, createdAtUtcMs: 1 }} />); });
  expect(screen.root.findAllByProps({ accessibilityLabel: 'Quên mật khẩu?' })).toHaveLength(0);
});

test('email sai không gửi, email hợp lệ được trim; đổi email xóa phản hồi cũ', async () => {
  await press('Quên mật khẩu?');
  await change('Email đặt lại mật khẩu', 'bad');
  await press('Gửi liên kết');
  expect(callback()).not.toHaveBeenCalled();
  expect(text()).toContain('Nhập địa chỉ email hợp lệ.');
  await change('Email đặt lại mật khẩu', '  Test@example.com  ');
  await press('Gửi liên kết');
  expect(callback()).toHaveBeenCalledWith('Test@example.com');
  expect(text()).toContain(PASSWORD_RESET_ACCEPTED_MESSAGE);
  await change('Email đặt lại mật khẩu', 'other@example.com');
  expect(text()).not.toContain(PASSWORD_RESET_ACCEPTED_MESSAGE);
});

test('nhấn liên tục chỉ gửi một lần, khóa ô email và có thể gửi lại sau hoàn tất', async () => {
  const pending = deferred();
  callback().mockReturnValueOnce(pending.promise);
  await press('Quên mật khẩu?');
  await change('Email đặt lại mật khẩu', 'demo@example.com');
  const send = find('Gửi liên kết').props.onPress as () => void;
  await renderer.act(() => { send(); send(); });
  expect(callback()).toHaveBeenCalledTimes(1);
  expect(find('Email đặt lại mật khẩu').props.editable).toBe(false);
  expect(find('Đang gửi liên kết').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  await renderer.act(async () => { pending.resolve(accepted); });
  await press('Gửi lại liên kết');
  expect(callback()).toHaveBeenCalledTimes(2);
});

test('đóng mở form không nhận kết quả cũ hoặc kết thúc trạng thái chờ của lần gửi mới', async () => {
  const first = deferred();
  const second = deferred();
  callback().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  await change('Email address', 'demo@example.com');
  await press('Quên mật khẩu?');
  await press('Gửi liên kết');
  await press('Quay lại đăng nhập');
  await press('Quên mật khẩu?');
  await press('Gửi liên kết');
  await renderer.act(async () => { first.resolve(accepted); });
  expect(text()).not.toContain(PASSWORD_RESET_ACCEPTED_MESSAGE);
  expect(find('Email đặt lại mật khẩu').props.editable).toBe(false);
  await renderer.act(async () => { second.resolve({ kind: 'failed', reason: 'network', message: 'Kiểm tra kết nối.' }); });
  expect(text()).toContain('Kiểm tra kết nối.');
  expect(find('Email đặt lại mật khẩu').props.editable).toBe(true);
});

test.each(['invalid-email', 'network', 'too-many-requests', 'unavailable'] as const)('hiển thị lỗi %s và cho phép thử lại', async reason => {
  callback().mockResolvedValueOnce({ kind: 'failed', reason, message: 'Lỗi thử nghiệm.' });
  await press('Quên mật khẩu?');
  await change('Email đặt lại mật khẩu', 'demo@example.com');
  await press('Gửi liên kết');
  expect(text()).toContain('Lỗi thử nghiệm.');
  expect(find('Gửi liên kết').props.disabled).toBe(false);
  expect(screen.root.findAllByProps({ accessibilityRole: 'alert' }).length).toBeGreaterThan(0);
});

test('callback từ chối bất ngờ không làm treo form hoặc lộ lỗi thô', async () => {
  callback().mockRejectedValueOnce(new Error('secret-token'));
  await press('Quên mật khẩu?');
  await change('Email đặt lại mật khẩu', 'demo@example.com');
  await press('Gửi liên kết');
  expect(find('Gửi liên kết').props.disabled).toBe(false);
  expect(text()).toContain('Dịch vụ đặt lại mật khẩu tạm thời không khả dụng.');
  expect(text()).not.toContain('secret-token');
});

test('Android back đóng reset và giữ dữ liệu đăng nhập', async () => {
  const add = jest.spyOn(BackHandler, 'addEventListener');
  await change('Email address', 'demo@example.com');
  await press('Quên mật khẩu?');
  const handler = add.mock.calls.find(call => call[0] === 'hardwareBackPress')?.[1];
  expect(handler).toBeDefined();
  await renderer.act(() => { expect(handler?.()).toBe(true); });
  expect(find('Email address').props.value).toBe('demo@example.com');
});

test('quay lại và chuyển đăng ký trong khi gửi không nhận lỗi cũ', async () => {
  const pending = deferred();
  callback().mockReturnValueOnce(pending.promise);
  await press('Quên mật khẩu?');
  await change('Email đặt lại mật khẩu', 'demo@example.com');
  await press('Gửi liên kết');
  await press('Quay lại đăng nhập');
  const tabs = screen.root.findAllByProps({ accessibilityRole: 'tab' }).filter(node => typeof node.props.onPress === 'function');
  await renderer.act(() => { (tabs[1].props.onPress as () => void)(); });
  await renderer.act(async () => { pending.reject(new Error('old-request-error')); });
  expect(text()).not.toContain('Dịch vụ đặt lại mật khẩu');
  expect(screen.root.findAllByProps({ accessibilityLabel: 'Email đặt lại mật khẩu' })).toHaveLength(0);
  expect(find('Confirm password')).toBeDefined();
});

test('chuyển sang khôi phục trong lúc gửi không hiện lại form reset khi quay về đăng nhập', async () => {
  const pending = deferred();
  callback().mockReturnValueOnce(pending.promise);
  await press('Quên mật khẩu?');
  await change('Email đặt lại mật khẩu', 'demo@example.com');
  await press('Gửi liên kết');
  await renderer.act(() => { screen.update(<LoginScreen {...props} recoveryUser={{ uid: 'a', email: 'a@example.com', displayName: null }} />); });
  expect(screen.root.findAllByProps({ accessibilityLabel: 'Email đặt lại mật khẩu' })).toHaveLength(0);
  await renderer.act(async () => { pending.resolve(accepted); });
  expect(text()).not.toContain(PASSWORD_RESET_ACCEPTED_MESSAGE);
});

test('unmount trong lúc gửi bỏ qua kết quả và tháo handler Android back', async () => {
  const pending = deferred();
  const remove = jest.fn();
  const add = jest.spyOn(BackHandler, 'addEventListener').mockReturnValue({ remove });
  await press('Quên mật khẩu?');
  await change('Email đặt lại mật khẩu', 'demo@example.com');
  callback().mockReturnValueOnce(pending.promise);
  await press('Gửi liên kết');
  expect(add).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
  await renderer.act(() => { screen.unmount(); });
  await renderer.act(async () => { pending.resolve(accepted); });
  expect(remove).toHaveBeenCalled();
  expect(props.onSignIn).not.toHaveBeenCalled();
});
