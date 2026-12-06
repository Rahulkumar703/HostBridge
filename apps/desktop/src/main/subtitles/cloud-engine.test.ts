import { describe, expect, it, vi } from 'vitest';
import type { SubtitleListening, SubtitleText } from '@hostbridge/shared';
import {
  buildCloudUrl,
  isWantedText,
  CloudEngine,
  rms,
  type CloudEngineOptions,
  type CloudSocket,
  type TokenResult,
} from './cloud-engine';

class FakeSocket implements CloudSocket {
  sent: (string | Int16Array)[] = [];
  closed: number | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {}
  send(d: string | Int16Array) {
    this.sent.push(d);
  }
  close(code?: number) {
    this.closed = code ?? 1000;
  }
  say(m: unknown) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  audio() {
    return this.sent.filter((s): s is Int16Array => typeof s !== 'string');
  }
}

const loud = (n = 1600) => new Int16Array(n).fill(4000);
const quiet = (n = 1600) => new Int16Array(n).fill(3);
const flush = () => new Promise<void>((r) => setImmediate(r));

function setup(
  tokens: TokenResult[] = [{ token: 'tok', keyId: 'k1' }],
  over: Partial<CloudEngineOptions> = {},
) {
  let t = 1_000_000;
  const sockets: FakeSocket[] = [];
  const texts: SubtitleText[] = [];
  const listening: SubtitleListening[] = [];
  const usage: [string, number, number][] = [];
  const failures: [string, string][] = [];
  const tokenQueue = [...tokens];
  const onUnavailable = vi.fn();
  const getToken = vi.fn(async () => tokenQueue.shift() ?? null);
  const engine = new CloudEngine({
    connect: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    getToken,
    emit: (x) => texts.push(x),
    onListening: (e) => listening.push(e),
    onUsage: (k, a, b) => usage.push([k, a, b]),
    onFailure: (k, f) => failures.push([k, f]),
    onUnavailable,
    model: 'universal-3-6-pro',
    languages: [],
    now: () => t,
    idleMs: 5000,
    ...over,
  });
  const tick = (ms: number) => void (t += ms);
  const push = (pcm: Int16Array, sourceId = 'mic:a') => engine.push({ sourceId, pcm });
  return {
    engine,
    sockets,
    texts,
    listening,
    usage,
    failures,
    onUnavailable,
    getToken,
    tick,
    push,
  };
}

describe('cloud engine', () => {
  it('opens no connection before there is speech', async () => {
    const { push, sockets, getToken } = setup();
    for (let i = 0; i < 5; i++) push(quiet());
    await flush();
    expect(sockets).toHaveLength(0);
    expect(getToken).not.toHaveBeenCalled();
  });

  it('opens one session on speech, sends the buffered start, then audio, and emits final turns', async () => {
    const { push, sockets, texts, tick } = setup();
    push(quiet());
    push(loud());
    await flush();
    expect(sockets).toHaveLength(1);
    expect(sockets[0]?.url).toContain('wss://streaming.assemblyai.com/v3/ws');
    expect(sockets[0]?.url).toContain('token=tok');
    expect(sockets[0]?.url).not.toContain('language_codes');
    sockets[0]?.say({ type: 'Begin', id: 'x' });
    expect(sockets[0]?.audio().length).toBeGreaterThanOrEqual(2); // the lead-in
    tick(100);
    push(loud());
    const before = sockets[0]?.audio().length ?? 0;
    expect(before).toBeGreaterThanOrEqual(3);
    // The live service sends turns without a type field.
    sockets[0]?.say({ end_of_turn: false, transcript: 'Hello' });
    sockets[0]?.say({ end_of_turn: true, transcript: ' Hello everyone. ' });
    sockets[0]?.say({ end_of_turn: true, transcript: '' });
    expect(texts).toEqual([{ sourceId: 'mic:a', seq: 0, text: 'Hello everyone.', final: true }]);
  });

  it('reports speaking and quiet', async () => {
    const { push, sockets, listening, tick } = setup();
    push(loud());
    await flush();
    sockets[0]?.say({ type: 'Begin' });
    sockets[0]?.say({ end_of_turn: true, transcript: 'Hi' });
    expect(listening.map((e) => e.speaking)).toEqual([true, false]);
    tick(10);
  });

  it('never sends chunks outside 50 to 1000 ms', async () => {
    const { push, sockets } = setup();
    push(loud(400)); // 25 ms
    await flush();
    sockets[0]?.say({ type: 'Begin' });
    push(loud(400));
    push(loud(16000)); // 1 s
    for (const chunk of sockets[0]?.audio() ?? []) {
      expect(chunk.length).toBeGreaterThanOrEqual(800);
      expect(chunk.length).toBeLessThanOrEqual(16000);
    }
  });

  it('ends the session after the quiet spell and counts usage once', async () => {
    const { push, sockets, usage, tick } = setup();
    push(loud());
    await flush();
    sockets[0]?.say({ type: 'Begin' });
    tick(6000);
    push(quiet());
    expect(sockets[0]?.sent).toContain(JSON.stringify({ type: 'Terminate' }));
    sockets[0]?.say({
      type: 'Termination',
      audio_duration_seconds: 7,
      session_duration_seconds: 8,
    });
    sockets[0]?.onclose?.({ code: 1000 });
    expect(usage).toEqual([['k1', 7, 8]]);
  });

  it('marks a key exhausted on Insufficient funds and moves to the next key', async () => {
    const { push, sockets, failures, texts, tick } = setup([
      { token: 't1', keyId: 'k1' },
      { token: 't2', keyId: 'k2' },
    ]);
    push(loud());
    await flush();
    sockets[0]?.say({ error: 'Unauthorized Connection: Insufficient funds' });
    sockets[0]?.onclose?.({ code: 1008 });
    expect(failures).toEqual([['k1', 'exhausted']]);
    await flush();
    expect(sockets).toHaveLength(2); // the call goes on with the next key
    expect(sockets[1]?.url).toContain('token=t2');
    sockets[1]?.say({ type: 'Begin' });
    tick(100);
    sockets[1]?.say({ end_of_turn: true, transcript: 'Still here' });
    expect(texts[0]?.text).toBe('Still here');
  });

  it('treats too many sessions as a wait, not as exhaustion, and does not reopen at once', async () => {
    const { push, sockets, failures, getToken } = setup();
    push(loud());
    await flush();
    sockets[0]?.say({ error: 'Unauthorized Connection: Too many concurrent sessions' });
    sockets[0]?.onclose?.({ code: 1008 });
    expect(failures).toEqual([['k1', 'rate']]);
    await flush();
    expect(getToken).toHaveBeenCalledTimes(1);
  });

  it('asks the caller to switch engines when no key is usable, once', async () => {
    const { push, onUnavailable } = setup([null]);
    push(loud());
    await flush();
    push(loud());
    await flush();
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(push(loud())).toBe(false);
  });

  it('retries later when no token could be made right now', async () => {
    const { push, sockets, getToken, tick } = setup(['later', { token: 't', keyId: 'k1' }]);
    push(loud());
    await flush();
    push(loud());
    await flush();
    expect(getToken).toHaveBeenCalledTimes(1); // backing off
    tick(3500);
    push(loud());
    await flush();
    expect(sockets).toHaveLength(1);
  });

  it('keeps under five new sessions a minute', async () => {
    const { push, sockets, tick } = setup(
      Array.from({ length: 10 }, (_, i) => ({ token: `t${i}`, keyId: 'k1' })),
    );
    for (let i = 0; i < 8; i++) {
      push(loud());
      await flush();
      const s = sockets.at(-1);
      s?.say({ type: 'Begin' });
      s?.say({ error: 'x' });
      s?.onclose?.({ code: 3005 });
      tick(3500);
    }
    expect(sockets.length).toBeLessThanOrEqual(4);
  });

  it('refuses a fourth source and bad messages', async () => {
    const { engine, push } = setup();
    expect(engine.push({ sourceId: '../x', pcm: loud() })).toBe(false);
    expect(engine.push({ sourceId: 'a', pcm: 'nope' })).toBe(false);
    for (const id of ['a', 'b', 'c']) expect(push(quiet(), id)).toBe(true);
    expect(push(quiet(), 'd')).toBe(false);
  });

  it('ends open sessions on dispose and counts the estimate', async () => {
    const { engine, push, sockets, usage, tick } = setup();
    push(loud());
    await flush();
    sockets[0]?.say({ type: 'Begin' });
    tick(2000);
    engine.dispose();
    expect(sockets[0]?.closed).toBe(1000);
    expect(sockets[0]?.sent).toContain(JSON.stringify({ type: 'Terminate' }));
    expect(usage[0]?.[0]).toBe('k1');
    expect(usage[0]?.[2]).toBe(2);
  });
});

describe('language filter', () => {
  it('keeps English, Hindi and mixed text with numbers and punctuation', () => {
    expect(isWantedText('Hello everyone, 3 items.')).toBe(true);
    expect(isWantedText('हेलो एवरीवन, कैसे हो?')).toBe(true);
    expect(isWantedText('Kal meeting है at 5 pm')).toBe(true);
  });
  it('drops other scripts and unsure or empty turns', () => {
    expect(isWantedText('ありがとうございました')).toBe(false);
    expect(isWantedText('한국어 입니다')).toBe(false);
    expect(isWantedText('Привет мир')).toBe(false);
    expect(isWantedText('12 34 !!')).toBe(false);
    expect(isWantedText('Hello there', [{ confidence: 0.2 }, { confidence: 0.3 }])).toBe(false);
    expect(isWantedText('Hello there', [{ confidence: 0.9 }])).toBe(true);
  });
  it('never emits a dropped turn', async () => {
    const { push, sockets, texts } = setup();
    push(loud());
    await flush();
    sockets[0]?.say({ type: 'Begin' });
    sockets[0]?.say({ end_of_turn: true, transcript: 'ありがとう' });
    sockets[0]?.say({ end_of_turn: true, transcript: 'Thanks' });
    expect(texts.map((t) => t.text)).toEqual(['Thanks']);
  });
});

describe('helpers', () => {
  it('builds the URL with the token and only adds languages when asked', () => {
    const u = new URL(buildCloudUrl('a b', 'universal-3-6-pro', []));
    expect(u.searchParams.get('token')).toBe('a b');
    expect(u.searchParams.get('sample_rate')).toBe('16000');
    expect(u.searchParams.has('language_codes')).toBe(false);
    expect(new URL(buildCloudUrl('t', 'm', ['en'])).searchParams.get('language_codes')).toBe(
      '["en"]',
    );
  });
  it('measures loudness', () => {
    expect(rms(new Int16Array(0))).toBe(0);
    expect(rms(loud(10))).toBe(4000);
  });
});
