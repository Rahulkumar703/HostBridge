/** How long a picked source stays valid before getDisplayMedia must use it. */
export const SELECTION_TTL_MS = 10_000;

export interface GrantedSource {
  id: string;
  name: string;
}

export interface CaptureSelection {
  /** Remember the sources the picker just showed; only these ids can be selected. */
  setListed(sources: readonly GrantedSource[]): void;
  /** Store a one-time selection. False if the id was not in the last listing. */
  select(id: string): boolean;
  /** Return the selection once, then clear it. Null if none or expired. */
  take(): GrantedSource | null;
  /** Store a one-time audio-only (computer sound) grant. */
  armAudioOnly(): void;
  /** Return true once if a fresh audio-only grant exists, then clear it. */
  takeAudioOnly(): boolean;
}

/** Pure selection state, with an injectable clock so expiry is testable. */
export function createCaptureSelection(
  now: () => number = Date.now,
  ttlMs: number = SELECTION_TTL_MS,
): CaptureSelection {
  let listed = new Map<string, string>();
  let selected: { source: GrantedSource; expiresAt: number } | null = null;

  let audioOnlyExpiresAt: number | null = null;

  return {
    armAudioOnly() {
      audioOnlyExpiresAt = now() + ttlMs;
    },
    takeAudioOnly() {
      const expiresAt = audioOnlyExpiresAt;
      audioOnlyExpiresAt = null;
      return expiresAt !== null && now() < expiresAt;
    },
    setListed(sources) {
      listed = new Map(sources.map((s) => [s.id, s.name]));
      selected = null;
    },
    select(id) {
      const name = listed.get(id);
      if (name === undefined) return false;
      selected = { source: { id, name }, expiresAt: now() + ttlMs };
      return true;
    },
    take() {
      const current = selected;
      selected = null;
      if (!current || now() >= current.expiresAt) return null;
      return current.source;
    },
  };
}
