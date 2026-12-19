import type { CallState } from '../realtime/types';

/** Most tiles (screens and cameras) that can share the main area. */
export const MAX_PINNED = 4;

/**
 * True when something is on the big stage (a screen share, yours or one you are watching, or a
 * person you pinned), so the other people go to the sidebar.
 */
export function isStaged(state: CallState, pinnedIds: readonly string[] = []): boolean {
  return (
    state.sharing ||
    state.participants.some((p) => !p.isLocal && p.shareTrack !== null) ||
    pinnedIds.some((id) => state.participants.some((p) => p.id === id))
  );
}

/** True when one more tile fits in the main area (`staged` = watched screens + pinned people). */
export function canPinMore(staged: number): boolean {
  return staged < MAX_PINNED;
}

/** Pins `id`, or unpins it when pinned. A pin beyond MAX_PINNED is refused (same list returned). */
export function togglePin(pinned: readonly string[], id: string): readonly string[] {
  if (pinned.includes(id)) return pinned.filter((entry) => entry !== id);
  return pinned.length >= MAX_PINNED ? pinned : [...pinned, id];
}

/** Removes pins of people who left. Returns the same array when nothing changed. */
export function dropGone(
  pinned: readonly string[],
  participants: readonly { id: string }[],
): readonly string[] {
  if (pinned.every((id) => participants.some((p) => p.id === id))) return pinned;
  return pinned.filter((id) => participants.some((p) => p.id === id));
}

/** Grid columns for `count` tiles in the main area: 1 full, 2 halves, 3-4 an equal grid. */
export function stageColumns(count: number): string {
  if (count <= 1) return 'grid-cols-1';
  return 'grid-cols-2';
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
