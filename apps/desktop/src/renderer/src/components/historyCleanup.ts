import type { HistoryApi } from '@hostbridge/shared';

function api(): HistoryApi | undefined {
  return (window as { hostbridge?: { history?: HistoryApi } }).hostbridge?.history;
}

/** Deletes the saved history of a room that was ended. Never blocks or fails the caller. */
export async function deleteRoomHistory(code: string): Promise<void> {
  try {
    await api()?.delete(code);
  } catch {
    // The history is also pruned after the next successful room refresh.
  }
}

/** Deletes saved history of rooms that no longer exist. Call only after a successful refresh. */
export async function pruneRoomHistory(liveCodes: string[]): Promise<void> {
  try {
    await api()?.prune(liveCodes);
  } catch {
    // Best effort; it runs again at the next refresh.
  }
}
