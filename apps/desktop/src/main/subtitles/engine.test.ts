import { describe, expect, it } from 'vitest';
import type { SubtitleText } from '@hostbridge/shared';
import { SubtitleEngine, normalizeText, type RecognizerLike } from './engine';
import { StreamPool } from './stream-pool';

interface FakeStream {
  id: number;
  fed: number;
}

/** A recognizer that "hears" one word per chunk and ends the sentence after `endAfter` words. */
function fakeRecognizer(endAfter = 2): RecognizerLike<FakeStream & { acceptWaveform(): void }> {
  let n = 0;
  type S = FakeStream & { acceptWaveform(): void };
  return {
    createStream: () => {
      const s: S = {
        id: n++,
        fed: 0,
        acceptWaveform() {
          s.fed++;
        },
      };
      return s;
    },
    isReady: () => false,
    decode: () => undefined,
    isEndpoint: (s) => s.fed >= endAfter,
    reset: (s) => {
      s.fed = 0;
    },
    getResult: (s) => ({
      text: s.fed === 0 ? '' : 'HELLO I AM'.split(' ').slice(0, s.fed).join(' '),
    }),
  };
}

const chunk = (sourceId: string): unknown => ({ sourceId, pcm: new Int16Array(1600) });

describe('SubtitleEngine', () => {
  it('emits partial then final text with a rising seq per source', () => {
    const out: SubtitleText[] = [];
    const engine = new SubtitleEngine(fakeRecognizer(), (t) => out.push(t));
    engine.push(chunk('a'));
    engine.push(chunk('a'));
    engine.push(chunk('a'));
    expect(out).toEqual([
      { sourceId: 'a', seq: 0, text: 'Hello', final: false },
      { sourceId: 'a', seq: 0, text: 'Hello I', final: true },
      { sourceId: 'a', seq: 1, text: 'Hello', final: false },
    ]);
  });

  it('refuses oversize, empty and malformed chunks', () => {
    const engine = new SubtitleEngine(fakeRecognizer(), () => undefined);
    expect(engine.push({ sourceId: 'a', pcm: new Int16Array(16_001) })).toBe(false);
    expect(engine.push({ sourceId: 'a', pcm: new Int16Array(0) })).toBe(false);
    expect(engine.push({ sourceId: 'a', pcm: new Float32Array(10) })).toBe(false);
    expect(engine.push({ sourceId: '', pcm: new Int16Array(10) })).toBe(false);
    expect(engine.push('nope')).toBe(false);
    expect(engine.activeStreams).toBe(0);
  });

  it('allows at most 3 active streams; a 4th source waits until a stream is idle', () => {
    const engine = new SubtitleEngine(fakeRecognizer(99), () => undefined);
    expect(['a', 'b', 'c'].every((id) => engine.push(chunk(id)))).toBe(true);
    expect(engine.push(chunk('d'))).toBe(false);
    expect(engine.activeStreams).toBe(3);
  });

  it('reuses a slot after a sentence ends with no pending text', () => {
    const engine = new SubtitleEngine(fakeRecognizer(1), () => undefined);
    for (const id of ['a', 'b', 'c']) engine.push(chunk(id)); // each ends its sentence at once
    expect(engine.push(chunk('d'))).toBe(true);
    expect(engine.activeStreams).toBe(3);
  });
});

describe('StreamPool', () => {
  it('never replaces a stream that is mid-sentence', () => {
    const disposed: number[] = [];
    let n = 0;
    const pool = new StreamPool(
      () => n++,
      (s) => disposed.push(s),
      2,
    );
    pool.acquire('a');
    pool.acquire('b');
    expect(pool.acquire('c')).toBeNull();
    pool.markEndpoint('a', true);
    expect(pool.acquire('c')).not.toBeNull();
    expect(disposed).toEqual([0]);
    expect(pool.has('a')).toBe(false);
  });
});

describe('normalizeText', () => {
  it('makes capitals read like a sentence', () => {
    expect(normalizeText(" I THINK  I'M HERE ")).toBe("I think I'm here");
    expect(normalizeText('   ')).toBe('');
  });
});

describe('SubtitleEngine rate limit and cleanup', () => {
  it('drops audio faster than 3x real time and recovers as time passes', () => {
    let t = 0;
    const engine = new SubtitleEngine(
      fakeRecognizer(99),
      () => undefined,
      3,
      () => t,
    );
    let accepted = 0;
    for (let i = 0; i < 40; i++) if (engine.push(chunk('a'))) accepted++;
    expect(accepted).toBe(10); // 1 s burst of 100 ms chunks
    t += 100; // 100 ms later: 300 ms of credit
    expect(engine.push(chunk('a'))).toBe(true);
    expect(engine.push(chunk('a'))).toBe(true);
    expect(engine.push(chunk('a'))).toBe(true);
    expect(engine.push(chunk('a'))).toBe(false);
  });

  it('forgets per-source state when the pool releases a stream', () => {
    const texts: SubtitleText[] = [];
    const engine = new SubtitleEngine(
      fakeRecognizer(2),
      (x) => texts.push(x),
      1,
      () => 0,
    );
    engine.push(chunk('a'));
    engine.push(chunk('a')); // final, seq 0 -> a now at endpoint, seq=1 kept
    engine.push(chunk('b')); // replaces a; a's state is deleted
    engine.push(chunk('b'));
    engine.push(chunk('a')); // replaces b; a starts again at seq 0
    expect(texts.at(-1)).toMatchObject({ sourceId: 'a', seq: 0, final: false });
  });
});
