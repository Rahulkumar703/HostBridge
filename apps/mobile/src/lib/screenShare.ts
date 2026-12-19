// Pure screen-share logic for the phone: no React Native imports, so it is unit tested in node.
import {
  DEFAULT_SCREEN_QUALITY,
  ROOM_MAX_SHARERS,
  SCREEN_PRESETS,
  type ScreenQuality,
} from '@hostbridge/shared';

export type ShareResult = 'started' | 'cancelled' | 'refused' | 'error';
export type ShareState = 'idle' | 'starting' | 'sharing' | 'stopping';

/**
 * Whether the phone can capture sound that plays on it. It cannot: @livekit/react-native-webrtc's
 * Android getDisplayMedia returns a video track only (no AudioPlaybackCaptureConfiguration), so
 * the share is silent. Flip this only after native audio-playback capture exists (see ADR-0027).
 */
export const SCREEN_SOUND_SUPPORTED = false;

export const SOUND_UNAVAILABLE_HINT = 'Sound is not available on this phone/version';

export interface ShareCaptureOptions {
  audio: boolean;
  contentHint: 'detail';
  resolution: { width: number; height: number; frameRate: number };
}

/** Options for `setScreenShareEnabled(true, options)`. Sound is only requested when it works. */
export function buildShareOptions(
  wantAudio: boolean,
  quality: ScreenQuality = DEFAULT_SCREEN_QUALITY,
): ShareCaptureOptions {
  const { width, height, frameRate } = SCREEN_PRESETS[quality];
  return {
    audio: wantAudio && SCREEN_SOUND_SUPPORTED,
    contentHint: 'detail',
    resolution: { width, height, frameRate },
  };
}

/** The sound checkbox: checked by default, disabled and unchecked when sound cannot work. */
export function soundCheckboxState(wantAudio: boolean): { checked: boolean; disabled: boolean } {
  return SCREEN_SOUND_SUPPORTED
    ? { checked: wantAudio, disabled: false }
    : { checked: false, disabled: true };
}

/** True when another person may still start sharing (the room allows ROOM_MAX_SHARERS). */
export function canStartShare(otherSharers: number): boolean {
  return otherSharers < ROOM_MAX_SHARERS;
}

function errorText(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown; message?: unknown; code?: unknown };
    return [e.name, e.code, e.message].filter((v) => typeof v === 'string').join(' ');
  }
  return typeof err === 'string' ? err : '';
}

/** Maps a failure from the capture/publish call to a result. Cancelling the system dialog is not an error. */
export function mapShareError(err: unknown): ShareResult {
  const text = errorText(err).toLowerCase();
  if (text.includes('notallowed') || text.includes('permission denied') || text.includes('cancel'))
    return 'cancelled';
  if (
    text.includes('permission') ||
    text.includes('not allowed to publish') ||
    text.includes('limit') ||
    text.includes('too many')
  )
    return 'refused';
  return 'error';
}

export type ShareEvent =
  'start' | 'started' | 'failed' | 'stop' | 'stopped' | 'ended' | 'call-ended';

/** idle -> starting -> sharing -> stopping -> idle. The system or the call ending always returns to idle. */
export function nextShareState(state: ShareState, event: ShareEvent): ShareState {
  switch (event) {
    case 'start':
      return state === 'idle' ? 'starting' : state;
    case 'started':
      return state === 'starting' ? 'sharing' : state;
    case 'failed':
      return state === 'starting' ? 'idle' : state;
    case 'stop':
      return state === 'sharing' ? 'stopping' : state;
    case 'stopped':
    case 'ended':
    case 'call-ended':
      return 'idle';
  }
}

/**
 * Android 14 "A single app" capture produces frames only while the captured app is on screen
 * and changing. True when `framesSent` has not grown over the last `windows` samples (oldest
 * first), i.e. viewers see nothing new. We never fake frames; we only explain.
 */
export function shareStalled(framesSent: readonly number[], windows = 3): boolean {
  if (framesSent.length < windows + 1) return false;
  const recent = framesSent.slice(-(windows + 1));
  return recent[recent.length - 1]! <= recent[0]!;
}

export const SHARE_STALLED_HINT =
  'Sharing one app: viewers only see it while that app is on screen. Open the app you are sharing.';

/** Friendly text for a result, or null when nothing should be shown. */
export function shareMessage(result: ShareResult): string | null {
  switch (result) {
    case 'started':
    case 'cancelled':
      return null;
    case 'refused':
      return `${ROOM_MAX_SHARERS} people are already sharing. Ask one to stop, then try again.`;
    case 'error':
      return 'Could not start sharing. Try again.';
  }
}
