import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from "expo-audio";
import { Vibration } from "react-native";
import type { FeedbackAdapters } from "./feedback-service";

let violationPlayer: AudioPlayer | null = null;
let endSessionPlayer: AudioPlayer | null = null;
let audioModeReady: Promise<void> | null = null;
let endSessionPlayback: AbortController | null = null;

async function playTimes(player: AudioPlayer, playCount: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return;
  player.loop = false;
  await player.seekTo(0);
  if (signal?.aborted) return;

  await new Promise<void>((resolve) => {
    let completedPlays = 0;
    let handlingCompletion = false;
    const subscription = player.addListener("playbackStatusUpdate", (status) => {
      if (signal?.aborted || !status.didJustFinish || handlingCompletion) return;
      handlingCompletion = true;
      completedPlays += 1;

      if (completedPlays >= playCount) {
        finish();
        return;
      }

      void player.seekTo(0).then(() => {
        if (signal?.aborted) return;
        handlingCompletion = false;
        player.play();
      }).catch(() => {
        finish();
      });
    });
    const finish = () => {
      subscription.remove();
      signal?.removeEventListener('abort', cancel);
      resolve();
    };
    const cancel = () => {
      try { player.pause(); } finally { finish(); }
    };
    signal?.addEventListener('abort', cancel, { once: true });
    player.play();
  });
}

async function playViolationBeep(): Promise<void> {
  audioModeReady ??= setAudioModeAsync({
    playsInSilentMode: true,
    interruptionMode: "mixWithOthers",
  });

  await audioModeReady;

  violationPlayer ??= createAudioPlayer(
    require("../../../assets/audio/notification_message-notification-alert-2-331726.mp3"),
  );

  await playTimes(violationPlayer, 1);
}

async function playEndSessionRing(): Promise<void> {
  stopEndSessionSound();
  const playback = new AbortController();
  endSessionPlayback = playback;
  try {
    audioModeReady ??= setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: "mixWithOthers",
    });

    await audioModeReady;
    if (playback.signal.aborted) return;
    endSessionPlayer ??= createAudioPlayer(
      require("../../../assets/audio/sound_1_drop_ring.mp3"),
    );
    await playTimes(endSessionPlayer, 3, playback.signal);
  } finally {
    if (endSessionPlayback === playback) endSessionPlayback = null;
  }
}

export function stopEndSessionSound(): void {
  endSessionPlayback?.abort();
  endSessionPlayback = null;
}

export const nativeFeedbackAdapters: FeedbackAdapters = {
  async vibrate() {
    Vibration.vibrate(50);
  },
  playSound: playViolationBeep,
  playEndSessionSound: playEndSessionRing,
};
