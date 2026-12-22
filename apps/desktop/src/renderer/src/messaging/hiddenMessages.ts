/**
 * "Delete for me": ids of messages hidden on this PC, kept per account in localStorage (the same
 * place the renderer keeps its other small preferences). Only ids are stored, never message text.
 * The server is not told; the message still exists for everyone else.
 */
const KEY = 'hostbridge.hiddenMessages.';
/** Oldest ids drop out past this, so the list cannot grow without end. */
export const HIDDEN_MAX = 5000;

const storage = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

export function loadHidden(userId: string): Set<string> {
  try {
    const raw = storage()?.getItem(KEY + userId);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(
      Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

export function saveHidden(userId: string, hidden: ReadonlySet<string>): void {
  try {
    storage()?.setItem(KEY + userId, JSON.stringify([...hidden].slice(-HIDDEN_MAX)));
  } catch {
    // storage full or blocked: the messages stay hidden until the app is closed
  }
}
