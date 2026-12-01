import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { nativeFeedbackAdapters, stopEndSessionSound } from '../src/features/settings/native-feedback';
import { createFeedbackService } from '../src/features/settings/feedback-service';

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
  setAudioModeAsync: jest.fn(async () => undefined),
}));

let onStatus: (status: { didJustFinish: boolean }) => void;
const remove = jest.fn();
const player = {
  loop: false,
  seekTo: jest.fn(async () => undefined),
  play: jest.fn(),
  pause: jest.fn(),
  addListener: jest.fn((_event: string, listener: typeof onStatus) => {
    onStatus = listener;
    return { remove };
  }),
};

async function flush() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

beforeEach(() => {
  stopEndSessionSound();
  jest.clearAllMocks();
  jest.mocked(createAudioPlayer).mockReturnValue(player as unknown as ReturnType<typeof createAudioPlayer>);
});

test('cancels completion sound before audio setup finishes', async () => {
  let ready!: () => void;
  jest.mocked(setAudioModeAsync).mockReturnValueOnce(new Promise<void>(resolve => { ready = resolve; }));
  const playback = nativeFeedbackAdapters.playEndSessionSound!();
  stopEndSessionSound();
  ready();
  await playback;
  expect(player.play).not.toHaveBeenCalled();
});

test('completion ring still plays three times without navigation', async () => {
  const playback = nativeFeedbackAdapters.playEndSessionSound!();
  await flush();
  for (let i = 0; i < 3; i++) {
    onStatus({ didJustFinish: true });
    await flush();
  }
  await playback;
  expect(player.play).toHaveBeenCalledTimes(3);
  expect(remove).toHaveBeenCalledTimes(1);
});

test('stops playing and prevents a pending repeat from restarting the ring', async () => {
  const playback = nativeFeedbackAdapters.playEndSessionSound!();
  await flush();
  onStatus({ didJustFinish: true });
  stopEndSessionSound();
  await playback;
  await flush();
  onStatus({ didJustFinish: true });
  expect(player.pause).toHaveBeenCalledTimes(1);
  expect(player.play).toHaveBeenCalledTimes(1);
  expect(remove).toHaveBeenCalledTimes(1);
});

test('navigation in the same turn cancels sound requested through the feedback service', async () => {
  const service = createFeedbackService({ getFeedbackSettings: jest.fn() }, nativeFeedbackAdapters);
  const playback = service.notifySoloSessionCompleted();
  stopEndSessionSound();
  await playback;
  expect(player.play).not.toHaveBeenCalled();
});
