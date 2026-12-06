import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUBTITLE_ENGINE,
  subtitleCloudStateSchema,
  subtitleKeyAddSchema,
  subtitleKeyIdSchema,
  subtitleKeyMoveSchema,
  subtitleKeyRenameSchema,
  subtitleSetEngineSchema,
} from './subtitle-cloud';
import { subtitleStatusSchema } from './subtitles';

describe('subtitle cloud schemas', () => {
  it('defaults to the local engine', () => {
    expect(DEFAULT_SUBTITLE_ENGINE).toBe('local');
  });

  it('accepts a normal key and trims it, and rejects odd ones', () => {
    expect(subtitleKeyAddSchema.parse({ label: ' Acc 1 ', key: ` ${'a'.repeat(32)} ` })).toEqual({
      label: 'Acc 1',
      key: 'a'.repeat(32),
    });
    for (const key of ['short', 'a b'.repeat(10), `${'a'.repeat(31)}!`, 'a'.repeat(81), '']) {
      expect(subtitleKeyAddSchema.safeParse({ label: 'x', key }).success).toBe(false);
    }
    expect(subtitleKeyAddSchema.safeParse({ label: '', key: 'a'.repeat(32) }).success).toBe(false);
    expect(
      subtitleKeyAddSchema.safeParse({ label: 'x'.repeat(41), key: 'a'.repeat(32) }).success,
    ).toBe(false);
  });

  it('checks ids, rename, move and engine payloads', () => {
    expect(subtitleKeyIdSchema.safeParse('abcdefgh-12').success).toBe(true);
    expect(subtitleKeyIdSchema.safeParse('../etc').success).toBe(false);
    expect(subtitleKeyRenameSchema.safeParse({ id: 'abcdefgh-12', label: 'n' }).success).toBe(true);
    expect(
      subtitleKeyMoveSchema.safeParse({ id: 'abcdefgh-12', direction: 'sideways' }).success,
    ).toBe(false);
    expect(subtitleSetEngineSchema.safeParse({ engine: 'cloud', confirmed: true }).success).toBe(
      true,
    );
    expect(subtitleSetEngineSchema.safeParse({ engine: 'cloud' }).success).toBe(false);
    expect(subtitleSetEngineSchema.safeParse({ engine: 'other', confirmed: true }).success).toBe(
      false,
    );
  });

  it('has no field that can carry a secret in the state the page receives', () => {
    const view = {
      engine: 'cloud',
      encryptionAvailable: true,
      keys: [
        {
          id: 'abcdefgh-12',
          label: 'A',
          tail: 'aaaa',
          secret: 'a'.repeat(32),
          state: 'ready',
          usage: { month: '2026-12', audioSeconds: 1, billedSeconds: 2, estimatedUsd: 0 },
        },
      ],
    };
    const parsed = subtitleCloudStateSchema.parse(view);
    expect(JSON.stringify(parsed)).not.toContain('a'.repeat(32));
    expect(
      subtitleCloudStateSchema.safeParse({ ...view, keys: [{ ...view.keys[0], tail: 'toolong' }] })
        .success,
    ).toBe(false);
  });

  it('lets the status say which engine is running', () => {
    expect(subtitleStatusSchema.parse({ state: 'on', engine: 'cloud' })).toEqual({
      state: 'on',
      engine: 'cloud',
    });
    expect(subtitleStatusSchema.safeParse({ state: 'on', engine: 'other' }).success).toBe(false);
  });
});
