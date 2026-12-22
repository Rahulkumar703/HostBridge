import { describe, expect, it } from 'vitest';
import { answerSettingsSchema } from './answers';
import {
  DEFAULT_SUBTITLE_PREFS,
  HISTORY_LIMITS,
  historyAppendSchema,
  historyEntrySchema,
  historyPruneSchema,
  subtitlePrefsSchema,
} from './history';

const entry = { t: 1, kind: 'line', who: 'A', src: 'mic', text: 'hi' } as const;

describe('history schemas', () => {
  it('defaults everything to off except subtitling other people, also from an empty or old object', () => {
    expect(subtitlePrefsSchema.parse({})).toEqual(DEFAULT_SUBTITLE_PREFS);
    expect(subtitlePrefsSchema.parse({ autoCopyLines: true }).saveHistory).toBe(false);
    const { subtitleOthers, ...rest } = DEFAULT_SUBTITLE_PREFS;
    expect(Object.values(rest).every((v) => v === false)).toBe(true);
    expect(subtitleOthers).toBe(true);
  });

  it('turns key rotation on for old answer settings without it', () => {
    const old = {
      enabled: true,
      mode: 'questions',
      includeShareAudio: true,
      providerOrder: ['groq', 'gemini'],
    };
    expect(answerSettingsSchema.parse(old).rotateKeys).toEqual({
      gemini: true,
      groq: true,
      subtitles: true,
    });
    expect(answerSettingsSchema.parse({ ...old, rotateKeys: { groq: false } }).rotateKeys).toEqual({
      gemini: true,
      groq: false,
      subtitles: true,
    });
  });

  it('parses old answer settings without autoAnswer as off', () => {
    const old = {
      enabled: true,
      mode: 'questions',
      includeShareAudio: true,
      providerOrder: ['groq', 'gemini'],
    };
    expect(answerSettingsSchema.parse(old).autoAnswer).toBe(false);
  });

  it('limits an append to 50 entries, 4000 characters and a valid room code', () => {
    const ok = { code: 'ABCDEFGHJK', session: 's', entries: [entry] };
    expect(historyAppendSchema.safeParse(ok).success).toBe(true);
    const many = Array.from({ length: HISTORY_LIMITS.maxAppendEntries + 1 }, () => entry);
    expect(historyAppendSchema.safeParse({ ...ok, entries: many }).success).toBe(false);
    expect(historyAppendSchema.safeParse({ ...ok, entries: [] }).success).toBe(false);
    expect(
      historyAppendSchema.safeParse({ ...ok, entries: [{ ...entry, text: 'x'.repeat(4001) }] })
        .success,
    ).toBe(false);
    expect(historyAppendSchema.safeParse({ ...ok, code: 'bad' }).success).toBe(false);
  });

  it('limits prune to 50 codes', () => {
    const codes = Array.from({ length: 51 }, () => 'ABCDEFGHJK');
    expect(historyPruneSchema.safeParse({ liveCodes: codes }).success).toBe(false);
    expect(historyPruneSchema.safeParse({ liveCodes: codes.slice(1) }).success).toBe(true);
  });
});

describe('answer links', () => {
  it('accepts qid and qt on entries and ignores an old saveAnswers key', () => {
    expect(subtitlePrefsSchema.parse({ saveAnswers: false })).toEqual(DEFAULT_SUBTITLE_PREFS);
    const e = { t: 1, kind: 'answer', who: 'AI', src: 'mic', text: 'a', qid: 3, qt: 2 };
    expect(historyEntrySchema.parse(e)).toMatchObject({ qid: 3, qt: 2 });
  });
});
