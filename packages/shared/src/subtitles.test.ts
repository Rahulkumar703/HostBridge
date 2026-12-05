import { describe, expect, it } from 'vitest';
import {
  SUBTITLE_MAX_CHUNK_SAMPLES,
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
});
