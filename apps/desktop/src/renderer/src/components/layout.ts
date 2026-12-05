import type { CallState } from '../realtime/types';

/**
 * True when something is pinned to the big stage (a screen share, yours or one you are watching,
 * or a person you pinned), so the other people go to the sidebar.
 */
export function isStaged(state: CallState, pinnedId: string | null = null): boolean {
  return (
    state.sharing ||
    state.participants.some((p) => !p.isLocal && p.shareTrack !== null) ||
    (pinnedId !== null && state.participants.some((p) => p.id === pinnedId))
  );
}

/** Video tiles keep this shape (width / height). */
export const VIDEO_RATIO = 16 / 9;

/** The largest box of the given ratio that fits inside width x height (whole pixels). */
export function fitBox(
  width: number,
  height: number,
  ratio: number = VIDEO_RATIO,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const fitWidth = Math.floor(Math.min(width, height * ratio));
  return { width: fitWidth, height: Math.floor(fitWidth / ratio) };
}
