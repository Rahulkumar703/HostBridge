import type { ChatPasteMode, ChatPasteStatus } from '@hostbridge/shared';
import { endsSentence } from './ends-sentence';

/**
 * Which subtitle lines go into ChatGPT, and when (ADR-0033, plan 3.3). No Electron here: the clock,
 * the timers and the page call are passed in. Nothing is kept or scheduled while the mode is off.
 */
export const CHAT_ORIGIN = 'https://chatgpt.com';
/** After a finished sentence: only long enough for a second line that arrives together with it. */
export const DONE_MS = 250;
/** After words that stop mid-sentence: probably a short pause. */
export const UNFINISHED_MS = 900;
/** Someone is speaking again. Not longer: a noisy microphone looks like speech all the time. */
export const QUIET_MS = 1500;
export const MAX_WAIT_MS = 20_000;
export const BUSY_RETRY_MS = 500;
export const DRAFT_RETRY_MS = 1000;
/** Words held back longer than this by a draft or a missing message box are forgotten. */
export const HELD_MAX_MS = 60_000;
/** A navigation can leave the page call unanswered for ever. */
export const CALL_TIMEOUT_MS = 3000;
export const MAX_PENDING_CHARS = 4000;

/** All the page may answer. Anything else counts as a failure: page text never comes back. */
const PAGE_RESULTS = [
  'ok',
  'busy',
  'draft',
  'no-composer',
  'no-send-button',
  'insert-failed',
  'wrong-page',
  'expired',
] as const;
export type PageResult = (typeof PAGE_RESULTS)[number];
const isPageResult = (value: unknown): value is PageResult =>
  (PAGE_RESULTS as readonly unknown[]).includes(value);

/**
 * The local test page's origin, the one other place lines may be pasted. Never in a packaged app,
 * and only an http://127.0.0.1 address.
 */
export function testChatOrigin(isPackaged: boolean, testHome: string | undefined): string | null {
  if (isPackaged || !testHome) return null;
  try {
    const { protocol, hostname, origin } = new URL(testHome);
    return protocol === 'http:' && hostname === '127.0.0.1' ? origin : null;
  } catch {
    return null;
  }
}

/** The origin of this address if lines may be pasted there, else null. */
export function chatOriginOf(url: string, testOrigin: string | null): string | null {
  try {
    const { protocol, origin } = new URL(url);
    // blob: addresses report the origin of their maker, so the protocol is checked too.
    if (protocol !== 'https:' && protocol !== 'http:') return null;
    return origin === CHAT_ORIGIN || origin === testOrigin ? origin : null;
  } catch {
    return null;
  }
}

/** Which conversation this address shows; null for a new chat that has no name yet. */
export function conversationOf(url: string): string | null {
  return /\/c\/([^/?#]+)/.exec(url)?.[1] ?? null;
}

/** One line of plain text: a line break typed into the box could send it. */
export function oneLine(text: string): string {
  return text.replace(/[\s\p{Cc}]+/gu, ' ').trim();
}

/** The newest part that fits, starting at a whole word. */
function newest(text: string): string {
  if (text.length <= MAX_PENDING_CHARS) return text;
  const start = text.length - MAX_PENDING_CHARS;
  const kept = text.slice(start);
  const space = kept.indexOf(' ');
  return text[start - 1] === ' ' || space < 0 ? kept : kept.slice(space + 1);
}

const join = (a: string, b: string): string => newest(a && b ? `${a} ${b}` : a || b);

export interface PasterDeps {
  /** True while the website's main frame is a page lines may be pasted into. */
  pageAllowed(): boolean;
  runInPage(text: string): Promise<unknown>;
  /** Stops the page call if it has not pressed send yet, and the scrolling after a send. */
  cancelInPage(): void;
  now(): number;
  /** Returns a cancel function. */
  schedule(run: () => void, ms: number): () => void;
  onStatus(): void;
  log(event: string, data?: Record<string, string | number>): void;
}

export interface Paster {
  /** `off` also while browser mode is closed. A change drops everything waiting. */
  setMode(mode: ChatPasteMode): void;
  setMyVoice(on: boolean): void;
  setOwnVoice(sourceId: string | null): void;
  addLine(line: { sourceId: string; text: string }): void;
  /** Someone started or stopped speaking; the words come later. */
  setSpeaking(sourceId: string, speaking: boolean): void;
  pageLoaded(): void;
  /** Forgets everything waiting; it is never sent later. */
  drop(): void;
  /** Something was sent to this conversation: a new chat gets its name from that. */
  asked(): boolean;
  status(): ChatPasteStatus;
}

export function createPaster(deps: PasterDeps): Paster {
  let mode: ChatPasteMode = 'off';
  let myVoice = false;
  let ownVoice: string | null = null;
  let state: 'ready' | 'busy' | 'draft' | 'paused' = 'ready';
  let pending = '';
  /** When the oldest and the newest waiting line arrived. */
  let firstAt = 0;
  let lastAt = 0;
  /** Who spoke since their last line: more words are probably coming. */
  const talking = new Set<string>();
  let cancelTimer: (() => void) | null = null;
  /** Waiting for ChatGPT or for the box: new lines do not move that timer. */
  let retrying = false;
  let inFlight = false;
  /** A question was sent: the page may still be keeping it in sight. */
  let sent = false;
  /** Raised by every drop, so a late answer never brings dropped text back. */
  let epoch = 0;

  const stopTimer = (): void => {
    cancelTimer?.();
    cancelTimer = null;
    retrying = false;
  };
  const setState = (next: typeof state): void => {
    if (state === next) return;
    state = next;
    deps.onStatus();
  };
  const drop = (): void => {
    epoch += 1;
    pending = '';
    talking.clear();
    stopTimer();
    if (inFlight || sent) deps.cancelInPage();
    sent = false;
  };
  const wait = (ms: number, retry: boolean): void => {
    stopTimer();
    retrying = retry;
    cancelTimer = deps.schedule(
      () => {
        cancelTimer = null;
        retrying = false;
        attempt();
      },
      Math.max(0, ms),
    );
  };

  /** Arranges the next call for the waiting text. */
  const plan = (): void => {
    if (mode === 'off' || inFlight || !pending || retrying) return;
    const quiet = talking.size > 0 ? QUIET_MS : endsSentence(pending) ? DONE_MS : UNFINISHED_MS;
    wait(Math.min(lastAt + quiet, firstAt + MAX_WAIT_MS) - deps.now(), false);
  };

  /** One page call that always settles; null means the outcome is unknown. */
  const call = (text: string): Promise<PageResult | null> =>
    new Promise((resolve) => {
      const cancel = deps.schedule(() => resolve(null), CALL_TIMEOUT_MS);
      const settle = (value: unknown): void => {
        cancel();
        resolve(isPageResult(value) ? value : null);
      };
      try {
        deps.runInPage(text).then(settle, () => settle(null));
      } catch {
        settle(null);
      }
    });

  function attempt(): void {
    if (mode === 'off' || inFlight || !pending) return;
    stopTimer();
    if (!deps.pageAllowed()) {
      drop();
      deps.onStatus();
      return;
    }
    const text = pending;
    const oldest = firstAt;
    const mine = epoch;
    const startedAt = deps.now();
    pending = '';
    talking.clear();
    inFlight = true;
    void call(text).then((result) => {
      inFlight = false;
      if (mine !== epoch) return plan(); // only lines that came after the drop
      deps.log('paste', {
        kind: result ?? 'no-answer',
        chars: text.length,
        ms: deps.now() - startedAt,
      });
      // Not inserted for certain, so it may be tried again.
      const keep = (): void => {
        if (result !== 'busy' && deps.now() - oldest > HELD_MAX_MS) return;
        pending = join(text, pending);
        firstAt = oldest;
      };
      if (result === 'ok') {
        sent = true;
        setState('ready');
        plan();
      } else if (result === 'busy' || result === 'draft') {
        keep();
        setState(result);
        if (pending) wait(result === 'busy' ? BUSY_RETRY_MS : DRAFT_RETRY_MS, true);
      } else if (result === 'no-composer') {
        setState('paused');
        keep(); // waits for the next line or page load: no polling
      } else if (result === 'no-send-button') {
        setState('draft'); // the text is in the box now
        if (pending) wait(DRAFT_RETRY_MS, true);
      } else if (result === 'wrong-page') {
        drop();
        deps.onStatus();
      } else {
        // It may or may not have been sent: never repeat it.
        setState('paused');
      }
    });
  }

  /** Until the page says which microphone is the person's own, none is pasted. */
  const isWanted = (sourceId: string): boolean =>
    sourceId.startsWith('share:') ||
    (sourceId.startsWith('mic:') && (myVoice || (ownVoice !== null && sourceId !== ownVoice)));

  return {
    setMode(next) {
      if (next === mode) return;
      mode = next;
      drop();
      state = 'ready';
    },
    setMyVoice(on) {
      if (myVoice && !on) drop();
      myVoice = on;
    },
    setOwnVoice(sourceId) {
      ownVoice = sourceId;
    },
    addLine({ sourceId, text }) {
      if (mode === 'off') return;
      talking.delete(sourceId);
      const clean = isWanted(sourceId) ? oneLine(text) : '';
      if (!clean || !deps.pageAllowed()) return;
      lastAt = deps.now();
      if (!pending) firstAt = lastAt;
      pending = join(pending, clean);
      plan();
    },
    setSpeaking(sourceId, speaking) {
      if (mode === 'off' || !isWanted(sourceId)) return;
      if (speaking) {
        talking.add(sourceId);
        plan();
      } else if (!pending) talking.delete(sourceId); // else its line is on the way
    },
    pageLoaded() {
      if (mode === 'off') return;
      stopTimer();
      setState('ready');
      // The page needs a moment to draw its message box.
      if (pending && !inFlight) wait(QUIET_MS, false);
    },
    drop,
    asked: () => inFlight || sent,
    status() {
      if (mode === 'off') return 'off';
      return deps.pageAllowed() ? state : 'elsewhere';
    },
  };
}
