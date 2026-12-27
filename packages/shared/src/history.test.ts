import { describe, expect, it } from 'vitest';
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
  it('starts with captions of others only, copied and saved, also from an empty or old object', () => {
    expect(subtitlePrefsSchema.parse({})).toEqual(DEFAULT_SUBTITLE_PREFS);
    expect(DEFAULT_SUBTITLE_PREFS).toEqual({
      autoCopyLines: true,
      captionPosition: null,
      subtitleOthers: true,
      subtitleOthersScreen: true,
      subtitleMyVoice: false,
      subtitleMySound: false,
      saveHistory: true,
      historyNoticeAccepted: true,
    });
    // What a person of an older version chose stays.
    const saved = { autoCopyLines: false, saveHistory: false, historyNoticeAccepted: false };
    expect(subtitlePrefsSchema.parse(saved)).toMatchObject(saved);
    // An older file has one switch for what others say and share.
    expect(subtitlePrefsSchema.parse({ subtitleOthers: false }).subtitleOthersScreen).toBe(false);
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

describe('files and entries of older versions', () => {
  it('loads preferences that still hold view and scrollToLatest, keeping the rest', () => {
    const old = { view: 'list', scrollToLatest: true, autoCopyLines: true, captionPosition: 0.5 };
    expect(subtitlePrefsSchema.parse(old)).toEqual({
      ...DEFAULT_SUBTITLE_PREFS,
      autoCopyLines: true,
      captionPosition: 0.5,
    });
  });

  it('accepts qid and qt on entries and ignores an old saveAnswers key', () => {
    expect(subtitlePrefsSchema.parse({ saveAnswers: false })).toEqual(DEFAULT_SUBTITLE_PREFS);
    const e = { t: 1, kind: 'answer', who: 'AI', src: 'mic', text: 'a', qid: 3, qt: 2 };
    expect(historyEntrySchema.parse(e)).toMatchObject({ qid: 3, qt: 2 });
  });
});
