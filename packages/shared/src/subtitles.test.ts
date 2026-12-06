import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUBTITLE_MODEL,
  SUBTITLE_MAX_CHUNK_SAMPLES,
  SUBTITLE_MODEL_IDS,
  subtitleListeningSchema,
  subtitleModelIdSchema,
  subtitleUserTermsSchema,
  subtitlePcmMessageSchema,
  subtitleStatusSchema,
  subtitleTextSchema,
} from './subtitles';

describe('subtitle schemas', () => {
  it('accepts a 100 ms chunk and rejects oversize or wrong types', () => {
    expect(
      subtitlePcmMessageSchema.safeParse({ sourceId: 'p1', pcm: new Int16Array(1600) }).success,
    ).toBe(true);
    expect(
      subtitlePcmMessageSchema.safeParse({
        sourceId: 'p1',
        pcm: new Int16Array(SUBTITLE_MAX_CHUNK_SAMPLES + 1),
      }).success,
    ).toBe(false);
    expect(subtitlePcmMessageSchema.safeParse({ sourceId: 'p1', pcm: [1, 2] }).success).toBe(false);
    expect(
      subtitlePcmMessageSchema.safeParse({ sourceId: '../x y', pcm: new Int16Array(1) }).success,
    ).toBe(false);
  });

  it('validates text and status', () => {
    expect(
      subtitleTextSchema.safeParse({ sourceId: 'a', seq: 0, text: 'Hi', final: true }).success,
    ).toBe(true);
    expect(
      subtitleTextSchema.safeParse({ sourceId: 'a', seq: -1, text: 'Hi', final: true }).success,
    ).toBe(false);
    expect(subtitleStatusSchema.safeParse({ state: 'downloading', percent: 101 }).success).toBe(
      false,
    );
    expect(subtitleStatusSchema.safeParse({ state: 'on' }).success).toBe(true);
    expect(subtitleStatusSchema.safeParse({ state: 'bogus' }).success).toBe(false);
  });

  it('offers exactly the two Parakeet models, default 110M, and no zipformer', () => {
    expect([...SUBTITLE_MODEL_IDS]).toEqual(['parakeet-110m', 'parakeet-0.6b']);
    expect(DEFAULT_SUBTITLE_MODEL).toBe('parakeet-110m');
    expect(subtitleModelIdSchema.safeParse('zipformer-en').success).toBe(false);
  });

  it('validates the listening event', () => {
    expect(
      subtitleListeningSchema.safeParse({ type: 'listening', sourceId: 'a', speaking: true })
        .success,
    ).toBe(true);
    expect(subtitleListeningSchema.safeParse({ sourceId: 'a', speaking: true }).success).toBe(
      false,
    );
    expect(
      subtitleTextSchema.safeParse({ type: 'listening', sourceId: 'a', speaking: true }).success,
    ).toBe(false);
  });

  it('limits user terms to 200 items of 60 characters', () => {
    expect(subtitleUserTermsSchema.safeParse(['Kafka']).success).toBe(true);
    expect(subtitleUserTermsSchema.safeParse(Array(200).fill('a')).success).toBe(true);
    expect(subtitleUserTermsSchema.safeParse(Array(201).fill('a')).success).toBe(false);
    expect(subtitleUserTermsSchema.safeParse(['x'.repeat(61)]).success).toBe(false);
    expect(subtitleUserTermsSchema.safeParse([1]).success).toBe(false);
  });
});
