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
