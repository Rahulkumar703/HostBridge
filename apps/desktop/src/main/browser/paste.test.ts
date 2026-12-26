import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatPasteMode } from '@hostbridge/shared';
import {
  BUSY_RETRY_MS,
  CALL_TIMEOUT_MS,
  chatOriginOf,
  conversationOf,
  createPaster,
  DONE_MS,
  DRAFT_RETRY_MS,
  HELD_MAX_MS,
  MAX_PENDING_CHARS,
  MAX_WAIT_MS,
  oneLine,
  QUIET_MS,
  testChatOrigin,
  UNFINISHED_MS,
} from './paste';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function setup(mode: ChatPasteMode = 'send') {
  const page = { allowed: true, answer: 'ok' as unknown };
  const run = vi.fn<(text: string) => Promise<unknown>>(() => Promise.resolve(page.answer));
  const cancel = vi.fn();
  const log = vi.fn();
  const onStatus = vi.fn();
  const paster = createPaster({
    pageAllowed: () => page.allowed,
    runInPage: run,
    cancelInPage: cancel,
    now: () => Date.now(),
    schedule(fn, ms) {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
    onStatus,
    log,
  });
  paster.setMode(mode);
  const say = (text: string, sourceId = 'share:a') => paster.addLine({ sourceId, text });
  const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms);
  const texts = () => run.mock.calls.map((call) => call[0]);
  return { paster, page, run, cancel, log, onStatus, say, tick, texts };
}

describe('turning it off during a call', () => {
  it.each(['drop', 'off'] as const)('cancels the running page call (%s)', async (how) => {
    const t = setup();
    t.run.mockReturnValue(new Promise(() => undefined));
    t.say('hello');
    if (how === 'drop') t.paster.drop();
    expect(t.cancel).not.toHaveBeenCalled(); // nothing was running yet
    t.say('hello');
    await t.tick(QUIET_MS);
    expect(t.run).toHaveBeenCalledTimes(1);
    if (how === 'drop') t.paster.drop();
    else t.paster.setMode('off');
    expect(t.cancel).toHaveBeenCalledTimes(1);
  });
});

describe('after a send', () => {
  it('stops the scrolling once when it is turned off, not while it stays on', async () => {
    const t = setup();
    t.say('What is Java?');
    await t.tick(DONE_MS);
    t.say('And Go?');
    await t.tick(DONE_MS);
    expect(t.cancel).not.toHaveBeenCalled();
    t.paster.setMode('off');
    expect(t.cancel).toHaveBeenCalledTimes(1);
    t.paster.drop();
    expect(t.cancel).toHaveBeenCalledTimes(1);
  });
});

describe('words held back', () => {
  it('forgets them after a minute behind a draft, and sends what is said later', async () => {
    const t = setup();
    t.page.answer = 'draft';
    t.say('old words');
    await t.tick(HELD_MAX_MS + DRAFT_RETRY_MS + UNFINISHED_MS);
    const tries = t.run.mock.calls.length;
    await t.tick(HELD_MAX_MS);
    expect(t.run).toHaveBeenCalledTimes(tries); // nothing waits, nothing polls
    expect(vi.getTimerCount()).toBe(0);
    t.page.answer = 'ok';
    t.say('new words');
    await t.tick(UNFINISHED_MS);
    expect(t.texts().at(-1)).toBe('new words');
  });

  it('keeps them while ChatGPT writes a long answer', async () => {
    const t = setup();
    t.page.answer = 'busy';
    t.say('next question');
    await t.tick(2 * HELD_MAX_MS);
    t.page.answer = 'ok';
    await t.tick(BUSY_RETRY_MS);
    expect(t.texts().at(-1)).toBe('next question');
    expect(t.paster.status()).toBe('ready');
  });

  it.each([
    ['https://chatgpt.com/', null],
    ['https://chatgpt.com/c/abc-1?model=x', 'abc-1'],
    ['https://chatgpt.com/g/g-1/c/abc-2#end', 'abc-2'],
  ])('knows the conversation of %s', (url, id) => {
    expect(conversationOf(url)).toBe(id);
  });
});

describe('which lines', () => {
  it('takes computer sound and others, never the own voice unless asked', async () => {
    const t = setup();
    t.say('unknown own', 'mic:me');
    t.say('other source', 'x:1');
    t.paster.setOwnVoice('mic:me');
    t.say('mine', 'mic:me');
    t.say('theirs', 'mic:you');
    await t.tick(QUIET_MS);
    t.say('computer', 'share:computer');
    await t.tick(QUIET_MS);
    expect(t.texts()).toEqual(['theirs', 'computer']);
    t.paster.setMyVoice(true);
    t.say('mine now', 'mic:me');
    await t.tick(QUIET_MS);
    t.paster.setOwnVoice(null);
    t.say('still mine', 'mic:me');
    await t.tick(QUIET_MS);
    expect(t.texts().slice(2)).toEqual(['mine now', 'still mine']);
  });

  it('drops the waiting text when the own voice is switched off again', async () => {
    const t = setup();
    t.paster.setMyVoice(true);
    t.say('mine', 'mic:me');
    t.paster.setMyVoice(false);
    await t.tick(MAX_WAIT_MS);
    expect(t.run).not.toHaveBeenCalled();
  });

  it('makes one line of plain text and ignores empty lines', async () => {
    expect(oneLine(' a\r\nb\u2028c\u2029d\te\u0000f\u0085g   h ')).toBe('a b c d e f g h');
    const t = setup();
    t.say(' \n\u0007 ');
    await t.tick(QUIET_MS);
    expect(t.run).not.toHaveBeenCalled();
  });
});

describe('send mode', () => {
  it('sends one message after a quiet pause', async () => {
    const t = setup();
    t.say('one');
    await t.tick(UNFINISHED_MS - 1);
    t.say('two', 'mic:other');
    t.paster.setOwnVoice('mic:me');
    t.say('three', 'mic:you');
    await t.tick(UNFINISHED_MS - 1);
    expect(t.run).not.toHaveBeenCalled();
    await t.tick(1);
    expect(t.run.mock.calls).toEqual([['one three']]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('sends a finished sentence almost at once', async () => {
    const t = setup();
    t.say('What is Java?');
    await t.tick(DONE_MS - 1);
    expect(t.run).not.toHaveBeenCalled();
    await t.tick(1);
    expect(t.texts()).toEqual(['What is Java?']);
  });

  it('waits for the rest when someone speaks on, but never longer than before', async () => {
    const t = setup();
    t.paster.setSpeaking('share:a', true);
    t.paster.setSpeaking('share:a', false);
    t.say('So tell me.');
    await t.tick(DONE_MS - 50);
    t.paster.setSpeaking('share:a', true);
    await t.tick(700);
    t.paster.setSpeaking('share:a', false); // the words are still being recognised
    await t.tick(100);
    expect(t.run).not.toHaveBeenCalled();
    t.say('What is Java?');
    await t.tick(DONE_MS);
    expect(t.texts()).toEqual(['So tell me. What is Java?']);
    // Noise that never becomes words.
    t.say('Next one.');
    t.paster.setSpeaking('share:a', true);
    await t.tick(QUIET_MS - 1);
    expect(t.run).toHaveBeenCalledTimes(1);
    await t.tick(1);
    expect(t.run).toHaveBeenCalledTimes(2);
    // The own voice, which is not sent, delays nothing.
    t.paster.setOwnVoice('mic:me');
    t.say('Last one.');
    t.paster.setSpeaking('mic:me', true);
    await t.tick(DONE_MS);
    expect(t.run).toHaveBeenCalledTimes(3);
  });

  it('sends at the latest 20 s after the first line', async () => {
    const t = setup();
    for (let at = 0; at < MAX_WAIT_MS; at += 1000) {
      t.paster.setSpeaking('share:b', true);
      t.say('x');
      await t.tick(1000);
    }
    expect(t.run).toHaveBeenCalledTimes(1);
    expect(t.texts()[0]?.split(' ')).toHaveLength(MAX_WAIT_MS / 1000);
  });

  it('keeps the newest text up to the cap, cut at a word', async () => {
    const t = setup();
    t.say('old '.repeat(1500));
    t.say('newest');
    await t.tick(QUIET_MS);
    const text = t.texts()[0] ?? '';
    expect(text.length).toBeLessThanOrEqual(MAX_PENDING_CHARS);
    expect(text.startsWith('old ')).toBe(true);
    expect(text.endsWith('old newest')).toBe(true);
  });

  it.each([
    ['busy', BUSY_RETRY_MS],
    ['draft', DRAFT_RETRY_MS],
  ])('waits while %s, keeps collecting and retries', async (answer, retry) => {
    const t = setup();
    t.page.answer = answer;
    t.say('one');
    await t.tick(UNFINISHED_MS);
    expect(t.paster.status()).toBe(answer);
    t.say('two');
    await t.tick(retry);
    expect(t.texts()).toEqual(['one', 'one two']);
    t.page.answer = 'ok';
    await t.tick(retry);
    expect(t.texts()[2]).toBe('one two');
    expect(t.paster.status()).toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps one call in flight and queues the rest', async () => {
    const t = setup();
    let finish: (value: string) => void = () => undefined;
    t.run.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    t.say('one');
    await t.tick(QUIET_MS);
    t.say('two');
    await t.tick(QUIET_MS);
    expect(t.run).toHaveBeenCalledTimes(1);
    finish('ok');
    await t.tick(QUIET_MS);
    expect(t.texts()).toEqual(['one', 'two']);
  });

  it.each([
    ['a timeout', () => new Promise<unknown>(() => undefined)],
    ['a rejection', () => Promise.reject(new Error('gone'))],
    ['a value that is not a status', () => Promise.resolve({ text: 'page text' })],
  ])('never repeats a message after %s', async (_name, answer) => {
    const t = setup();
    t.run.mockImplementationOnce(answer);
    t.say('one');
    await t.tick(QUIET_MS + CALL_TIMEOUT_MS);
    expect(t.paster.status()).toBe('paused');
    await t.tick(MAX_WAIT_MS);
    expect(t.run).toHaveBeenCalledTimes(1);
    t.say('two');
    await t.tick(QUIET_MS);
    expect(t.texts()).toEqual(['one', 'two']);
    expect(JSON.stringify(t.log.mock.calls)).not.toContain('page text');
  });

  it('drops a message that is in the box without a send button', async () => {
    const t = setup();
    t.page.answer = 'no-send-button';
    t.say('one');
    await t.tick(QUIET_MS);
    expect(t.paster.status()).toBe('draft');
    await t.tick(MAX_WAIT_MS);
    expect(t.run).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the text while paused and retries only on a line or a page load', async () => {
    const t = setup();
    t.page.answer = 'no-composer';
    t.say('one');
    await t.tick(QUIET_MS);
    expect(t.paster.status()).toBe('paused');
    expect(vi.getTimerCount()).toBe(0);
    t.say('two');
    await t.tick(QUIET_MS);
    expect(t.texts()).toEqual(['one', 'one two']);
    t.page.answer = 'ok';
    t.paster.pageLoaded();
    await t.tick(QUIET_MS);
    expect(t.texts()[2]).toBe('one two');
    expect(t.paster.status()).toBe('ready');
  });

  it('drops lines elsewhere and never sends them later', async () => {
    const t = setup();
    t.say('before');
    t.page.allowed = false;
    expect(t.paster.status()).toBe('elsewhere');
    await t.tick(QUIET_MS); // found out at send time
    t.say('there');
    t.page.allowed = true;
    await t.tick(MAX_WAIT_MS);
    expect(t.run).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not bring back text dropped during a call', async () => {
    const t = setup();
    let finish: (value: string) => void = () => undefined;
    t.run.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    t.say('one');
    await t.tick(QUIET_MS);
    t.paster.drop();
    finish('busy');
    await t.tick(MAX_WAIT_MS);
    expect(t.run).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('turning it off clears the text and the timers, and off keeps nothing', async () => {
    const t = setup();
    t.say('one');
    t.paster.setMode('off');
    expect(vi.getTimerCount()).toBe(0);
    expect(t.paster.status()).toBe('off');
    t.say('two');
    t.paster.pageLoaded();
    expect(vi.getTimerCount()).toBe(0);
    t.paster.setMode('send');
    await t.tick(MAX_WAIT_MS);
    expect(t.run).not.toHaveBeenCalled();
  });

  it('logs modes, statuses, counts and milliseconds only', async () => {
    const t = setup();
    t.say('secret words');
    await t.tick(QUIET_MS);
    expect(t.log).toHaveBeenCalledWith('paste', { kind: 'ok', chars: 12, ms: 0 });
    expect(JSON.stringify(t.log.mock.calls)).not.toContain('secret');
  });
});

describe('allowed page', () => {
  it('is exactly https://chatgpt.com, and the local test page only when not packaged', () => {
    expect(chatOriginOf('https://chatgpt.com/c/1', null)).toBe('https://chatgpt.com');
    for (const url of [
      'http://chatgpt.com/',
      'https://www.chatgpt.com/',
      'https://chatgpt.com.example.net/',
      'https://chatgpt.com:8443/',
      'blob:https://chatgpt.com/1',
      'http://127.0.0.1:5/',
      '',
    ]) {
      expect(chatOriginOf(url, null)).toBeNull();
    }
    const local = testChatOrigin(false, 'http://127.0.0.1:5/home');
    expect(local).toBe('http://127.0.0.1:5');
    expect(chatOriginOf('http://127.0.0.1:5/chat', local)).toBe(local);
    expect(chatOriginOf('http://127.0.0.1:6/chat', local)).toBeNull();
    expect(testChatOrigin(true, 'http://127.0.0.1:5/')).toBeNull();
    for (const home of ['https://127.0.0.1/', 'http://localhost:5/', 'http://example.com/', 'x']) {
      expect(testChatOrigin(false, home)).toBeNull();
    }
  });
});
