import { useSyncExternalStore } from 'react';
import { DEFAULT_CAMERA_QUALITY, parseCameraQuality, type CameraQuality } from '@hostbridge/shared';
import { DEFAULT_SCREEN_CHOICE, parseScreenChoice, type ScreenChoice } from './videoQuality';

/** The saved defaults for your own camera and screen share (Settings, "Video quality"). */
export interface VideoQualityPrefs {
  camera: CameraQuality;
  screen: ScreenChoice;
}

export const VIDEO_QUALITY_KEY = 'hostbridge.videoQuality';

export const DEFAULT_VIDEO_QUALITY_PREFS: VideoQualityPrefs = {
  camera: DEFAULT_CAMERA_QUALITY,
  screen: DEFAULT_SCREEN_CHOICE,
};

/** Anything unknown falls back to the defaults, so a damaged value never breaks a call. */
export function normalizePrefs(value: unknown): VideoQualityPrefs {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  return { camera: parseCameraQuality(v['camera']), screen: parseScreenChoice(v['screen']) };
}

function read(): VideoQualityPrefs {
  try {
    const raw =
      typeof localStorage === 'undefined' ? null : localStorage.getItem(VIDEO_QUALITY_KEY);
    return normalizePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return DEFAULT_VIDEO_QUALITY_PREFS;
  }
}

let current: VideoQualityPrefs | null = null;
const listeners = new Set<() => void>();

export function getVideoQualityPrefs(): VideoQualityPrefs {
  current ??= read();
  return current;
}

export function setVideoQualityPrefs(patch: Partial<VideoQualityPrefs>): void {
  const next = normalizePrefs({ ...getVideoQualityPrefs(), ...patch });
  if (next.camera === current?.camera && next.screen === current?.screen) return;
  current = next;
  try {
    localStorage.setItem(VIDEO_QUALITY_KEY, JSON.stringify(next));
  } catch {
    // Not saved this time; the choice still works for this run.
  }
  for (const listener of [...listeners]) listener();
}

/** Test helper: forget the cached value so the next read goes to storage again. */
export function resetVideoQualityPrefsForTests(): void {
  current = null;
  listeners.clear();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useVideoQualityPrefs(): VideoQualityPrefs {
  return useSyncExternalStore(subscribe, getVideoQualityPrefs);
}
