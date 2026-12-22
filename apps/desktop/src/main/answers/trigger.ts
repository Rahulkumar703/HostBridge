/**
 * When to answer (RA-04, RA-05). Pure: no Electron, no real timers (the timer is injected).
 */

const ENGLISH_STARTERS = new Set([
  'what',
  'whats',
  "what's",
  'why',
  'how',
  'hows',
  "how's",
  'who',
  'whom',
  'whose',
  'when',
  'where',
  'which',
  'is',
  'are',
  'was',
  'were',
  'am',
  'do',
  'does',
  'did',
  'can',
  'could',
  'will',
  'would',
  'should',
  'shall',
  'may',
  'might',
  'have',
  'has',
  'had',
  'isnt',
  "isn't",
  "aren't",
  "don't",
  "doesn't",
  "can't",
  "won't",
  'explain',
  'describe',
]);

/** Words an interviewer starts with before the real question ("okay so, what ..."). */
const FILLERS = new Set([
  'um',
  'uh',
  'hmm',
  'so',
  'and',
  'but',
  'okay',
  'ok',
  'alright',
  'well',
  'now',
  'then',
  'also',
  'please',
  'right',
  'yeah',
  'yes',
  'sure',
  'great',
]);

/** Hindi question words, Latin and Devanagari. Hindi puts them mid-sentence, so any position counts. */
const HINDI_MARKERS = new Set([
  'kya',
  'kaise',
  'kaisa',
  'kaisi',
  'kyun',
  'kyon',
  'kyu',
  'kaun',
  'kab',
  'kahan',
  'kahaan',
  'kitna',
  'kitne',
  'kitni',
  'kaunsa',
  'kaunsi',
  'konsa',
  'konsi',
  'क्या',
  'कैसे',
  'कैसा',
  'कैसी',
  'क्यों',
  'क्यूँ',
  'कौन',
  'कब',
  'कहाँ',
  'कहां',
  'कितना',
  'कितने',
  'कितनी',
  'कौनसा',
  'कौनसी',
]);

const PHRASES = [
  'tell me about',
  'tell us about',
  'tell me more',
  'walk me through',
  'talk me through',
  'give me an example',
];

const MAX_FILLERS = 3;

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[“”"(),.!;:…]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 0);
}

/** Does this text look like a question that deserves an answer ("Questions only" mode)? */
export function isQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 3) return false;
  if (/[?？]["')\s]*$/.test(trimmed)) return true;
  const list = words(trimmed);
  if (list.some((w) => HINDI_MARKERS.has(w))) return true;
  let i = 0;
  while (i < list.length && i < MAX_FILLERS && FILLERS.has(list[i] ?? '')) i++;
  const first = list[i];
  if (first !== undefined && ENGLISH_STARTERS.has(first)) return true;
  const rest = list.slice(i).join(' ');
  return PHRASES.some((p) => rest.startsWith(p));
}

/** Schedules `fn` after `ms` and returns a function that cancels it. */
export type Schedule = (ms: number, fn: () => void) => () => void;

export const defaultSchedule: Schedule = (ms, fn) => {
  const handle = setTimeout(fn, ms);
  return () => clearTimeout(handle);
};

export const SETTLE_MS = 2500;
/** Extra wait when the last words do not end a sentence (the speaker is probably still thinking). */
export const INCOMPLETE_EXTRA_MS = 1500;
const MAX_MERGED_CHARS = 1500;

export interface Candidate {
  source: string;
  text: string;
}

export interface QuestionTrackerOptions {
  /** Called once a source has been quiet for the settle time and the merged text passes `accept`. */
  onCandidate: (candidate: Candidate) => void;
  /** The mode check, for example `isQuestion` or `() => true` for "Every line". */
  accept: (text: string) => boolean;
  schedule?: Schedule;
  /** Quiet time before a source's lines become one candidate; may change while running. */
  settleMs?: number | (() => number);
}

export interface QuestionTracker {
  /** A final subtitle line from `source`. Restarts that source's settle timer. */
  push(source: string, text: string): void;
  /** Drops pending lines and timers (call when answering stops or the call ends). */
  reset(): void;
}

/**
 * Lines from one source that arrive within the settle time are merged; when the source is quiet
 * for `settleMs` the merged text becomes one candidate. A timer exists only while lines are pending.
 */
export function createQuestionTracker(options: QuestionTrackerOptions): QuestionTracker {
  const schedule = options.schedule ?? defaultSchedule;
  const settleOf = (): number =>
    typeof options.settleMs === 'function' ? options.settleMs() : (options.settleMs ?? SETTLE_MS);
  const pending = new Map<string, { parts: string[]; cancel: () => void }>();

  function settle(source: string): void {
    const entry = pending.get(source);
    if (!entry) return;
    pending.delete(source);
    let text = entry.parts.join(' ');
    if (text.length > MAX_MERGED_CHARS) text = text.slice(-MAX_MERGED_CHARS);
    if (options.accept(text)) options.onCandidate({ source, text });
  }

  return {
    push(source, text) {
      const clean = text.trim();
      if (!clean) return;
      const entry = pending.get(source);
      entry?.cancel();
      const parts = entry ? [...entry.parts, clean] : [clean];
      // A line that stops mid-sentence waits longer: the question is probably not finished.
      const wait = settleOf() + (/[.?!？…]["')\s]*$/.test(clean) ? 0 : INCOMPLETE_EXTRA_MS);
      pending.set(source, { parts, cancel: schedule(wait, () => settle(source)) });
    },
    reset() {
      for (const entry of pending.values()) entry.cancel();
      pending.clear();
    },
  };
}
