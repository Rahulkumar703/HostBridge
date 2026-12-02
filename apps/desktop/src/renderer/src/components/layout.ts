import type { CallState } from '../realtime/types';

/** True when a screen share is pinned (yours, or one you are watching), so people go to the sidebar. */
export function isStaged(state: CallState): boolean {
  return state.sharing || state.participants.some((p) => !p.isLocal && p.shareTrack !== null);
}
