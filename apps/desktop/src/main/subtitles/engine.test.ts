import { describe, expect, it } from 'vitest';
import type { SubtitleListening, SubtitleText } from '@hostbridge/shared';
import {
  MAX_QUEUED_SEGMENTS,
  SubtitleEngine,
  joinHotwords,
  normalizeText,
  type DiagKind,
  type EngineOptions,
  type OfflineRecognizerLike,
  type VadLike,
} from './engine';
import { StreamPool } from './stream-pool';

/** A VAD that treats a loud window as speech and closes the phrase at the first quiet window. */
function fakeVad(): VadLike {
  let parts: Float32Array[] = [];
  let detected = false;
  const done: { start: number; samples: Float32Array }[] = [];
  return {
    acceptWaveform(w) {
      if ((w[0] ?? 0) > 0.1) {
        detected = true;
        parts.push(w.slice());
      } else if (detected) {
        detected = false;
        const samples = new Float32Array(parts.length * 512);
        parts.forEach((p, i) => samples.set(p, i * 512));
        parts = [];
        done.push({ start: 0, samples });
      }
    },
    isDetected: () => detected,
    isEmpty: () => done.length === 0,
    front: (external: boolean) => {
      if (external) throw new Error('External buffers are not allowed');
      return done[0] as { start: number; samples: Float32Array };
    },
    pop: () => void done.shift(),
  };
}

interface Decoded {
  hotwords: string | undefined;
  samples: number;
}

/** Decodes to "t0", "t1", ... or, with `manual`, waits until the test releases each decode. */
function fakeRecognizer(manual = false, texts: (n: number) => string = (n) => `T${n}`) {
  const decoded: Decoded[] = [];
  const waiting: (() => void)[] = [];
  let n = 0;
  const recognizer: OfflineRecognizerLike = {
    createStream(hotwords) {
      const entry: Decoded = { hotwords, samples: 0 };
      decoded.push(entry);
      return {
        acceptWaveform: ({ samples }: { samples: Float32Array }) => {
          entry.samples = samples.length;
        },
        entry,
      } as never;
    },
    async decodeAsync() {
      const text = texts(n++);
      if (manual) await new Promise<void>((r) => waiting.push(r));
      return { text };
    },
  };
  return { recognizer, decoded, release: () => waiting.shift()?.() };
}

const loud = (sourceId: string): unknown => ({ sourceId, pcm: new Int16Array(1600).fill(10_000) });
const quiet = (sourceId: string): unknown => ({ sourceId, pcm: new Int16Array(1600) });
const tick = (): Promise<void> => new Promise((r) => setImmediate(r));

function make(extra: Partial<EngineOptions> = {}, rec = fakeRecognizer()) {
  const out: SubtitleText[] = [];
  const listening: SubtitleListening[] = [];
  const diags: [DiagKind, number][] = [];
  const engine = new SubtitleEngine({
    recognizer: rec.recognizer,
    createVad: fakeVad,
    emit: (t) => out.push(t),
    onListening: (e) => listening.push(e),
    onDiag: (k, c) => diags.push([k, c]),
    now: () => 0,
    ...extra,
  });
  const say = (id = 'a'): void => {
    engine.push(loud(id));
    engine.push(quiet(id));
  };
  return { engine, out, listening, diags, say, rec };
}

describe('SubtitleEngine phrases', () => {
  it('emits one final line per phrase with a rising seq per source', async () => {
    const { say, out } = make();
    say();
    await tick();
    say();
    await tick();
    expect(out).toEqual([
      { sourceId: 'a', seq: 0, text: 'T0', final: true },
      { sourceId: 'a', seq: 1, text: 'T1', final: true },
    ]);
  });

  it('sends listening on speech start and end, only on changes', () => {
    const { engine, listening } = make();
    engine.push(loud('a'));
    engine.push(loud('a'));
    engine.push(quiet('a'));
    engine.push(quiet('a'));
    expect(listening).toEqual([
      { type: 'listening', sourceId: 'a', speaking: true },
      { type: 'listening', sourceId: 'a', speaking: false },
    ]);
  });

  it('adds 0.4 s of trailing silence to the decoded audio', async () => {
    const { say, rec } = make();
    say();
    await tick();
    // 4 speech windows of 512 (the carried-over 64 samples make the 4th) + 0.4 s (6400)
    expect(rec.decoded[0]?.samples).toBe(2048 + 6400);
  });

  it('emits nothing and keeps seq when a phrase decodes to empty text', async () => {
    const { say, out } = make(
      {},
      fakeRecognizer(false, (n) => (n === 0 ? '  ' : 'Hi')),
    );
    say();
    await tick();
    say();
    await tick();
    expect(out).toEqual([{ sourceId: 'a', seq: 0, text: 'Hi', final: true }]);
  });

  it('applies the corrector after normalizing', async () => {
    const seen: string[] = [];
    const { say, out } = make(
      {
        corrector: {
          correct: (t) => {
            seen.push(t);
            return t.replace('Cube', 'Kubernetes');
          },
        },
      },
      fakeRecognizer(false, () => '  cube   i think '),
    );
    say();
    await tick();
    expect(seen).toEqual(['Cube I think']);
    expect(out[0]?.text).toBe('Kubernetes I think');
  });

  it('recovers from a decode error and reports it', async () => {
    const rec = fakeRecognizer();
    let calls = 0;
    const original = rec.recognizer.decodeAsync.bind(rec.recognizer);
    rec.recognizer.decodeAsync = async (s) => {
      if (calls++ === 0) throw new Error('boom');
      return original(s);
    };
    const { say, out, diags } = make({}, rec);
    say();
    await tick();
    say();
    await tick();
    expect(diags).toEqual([['decode-error', 1]]);
    expect(out).toHaveLength(1);
  });

  it('refuses oversize, empty and malformed chunks', () => {
    const { engine } = make();
    expect(engine.push({ sourceId: 'a', pcm: new Int16Array(16_001) })).toBe(false);
    expect(engine.push({ sourceId: 'a', pcm: new Int16Array(0) })).toBe(false);
    expect(engine.push({ sourceId: 'a', pcm: new Float32Array(10) })).toBe(false);
    expect(engine.push({ sourceId: '', pcm: new Int16Array(10) })).toBe(false);
    expect(engine.push('nope')).toBe(false);
    expect(engine.activeStreams).toBe(0);
  });
});

describe('SubtitleEngine hotwords', () => {
  it('joins hotwords with "/" for each phrase and applies new terms to the next phrase', async () => {
    const { engine, say, rec } = make({ hotwords: ['Kubernetes', 'PostgreSQL'] });
    say();
    await tick();
    engine.setTerms(['React', 'Spring Boot']);
    say();
    await tick();
    expect(rec.decoded.map((d) => d.hotwords)).toEqual([
      'Kubernetes/PostgreSQL',
      'React/Spring Boot',
    ]);
  });

  it('passes no hotwords when the list is empty and drops entries that contain "/"', async () => {
    expect(joinHotwords(['CI/CD', ' Redis ', '', 'a\nb'])).toBe('Redis');
    const { say, rec } = make({ hotwords: [] });
    say();
    await tick();
    expect(rec.decoded[0]?.hotwords).toBeUndefined();
  });
});

describe('SubtitleEngine limits', () => {
  it('allows a 4 s burst, then drops audio faster than 3x real time and counts the drops', () => {
    const { engine, diags } = make();
    let accepted = 0;
    for (let i = 0; i < 60; i++) if (engine.push(quiet('a'))) accepted++;
    expect(accepted).toBe(40); // 4 s burst of 100 ms chunks
    expect(engine.diagnostics['rate-drop']).toBe(20);
    expect(diags.filter(([k]) => k === 'rate-drop')).toEqual([
      ['rate-drop', 1],
      ['rate-drop', 20],
    ]);
  });

  it('recovers credit as time passes', () => {
    let t = 0;
    const { engine } = make({ now: () => t });
    for (let i = 0; i < 40; i++) engine.push(quiet('a'));
    expect(engine.push(quiet('a'))).toBe(false);
    t += 100; // 300 ms of credit
    expect([1, 2, 3, 4].map(() => engine.push(quiet('a')))).toEqual([true, true, true, false]);
  });

  it('queues at most 3 phrases behind the running one and drops the oldest', async () => {
    const rec = fakeRecognizer(true);
    const { say, out, engine, diags } = make({}, rec);
    for (let i = 0; i < 6; i++) say();
    expect(engine.diagnostics['queue-drop']).toBe(6 - 1 - MAX_QUEUED_SEGMENTS);
    expect(diags[0]).toEqual(['queue-drop', 1]);
    for (let i = 0; i < 6; i++) {
      rec.release();
      await tick();
    }
    // phrase 1 ran; phrases 2 and 3 were dropped; 4, 5 and 6 follow in order
    expect(out.map((t) => t.text)).toEqual(['T0', 'T1', 'T2', 'T3']);
    expect(out.map((t) => t.seq)).toEqual([0, 1, 2, 3]);
  });

  it('allows at most 3 sources, logs the refusal, and frees a slot when a source is idle', async () => {
    const { engine, diags, say } = make();
    for (const id of ['a', 'b', 'c']) engine.push(loud(id)); // all mid-speech
    expect(engine.push(loud('d'))).toBe(false);
    expect(engine.activeStreams).toBe(3);
    expect(diags).toContainEqual(['stream-cap', 1]);
    engine.push(quiet('a'));
    await tick();
    expect(engine.push(loud('d'))).toBe(true); // a is idle, so d takes its slot
    expect(engine.activeStreams).toBe(3);
    void say;
  });

  it('stops after dispose', async () => {
    const { engine, say, out } = make();
    engine.dispose();
    say();
    await tick();
    expect(out).toEqual([]);
    expect(engine.push(loud('a'))).toBe(false);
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
  it('makes all-capital text read like a sentence', () => {
    expect(normalizeText(" I THINK  I'M HERE ")).toBe("I think I'm here");
    expect(normalizeText('   ')).toBe('');
  });

  it('keeps the casing and punctuation of mixed-case model output', () => {
    expect(normalizeText('we use Spring Boot, and i like React.')).toBe(
      'We use Spring Boot, and I like React.',
    );
  });
});
