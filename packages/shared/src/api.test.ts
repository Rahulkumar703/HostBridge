import { describe, expect, it } from 'vitest';
import { DISPLAY_NAME_MAX_LENGTH, TOKEN_TTL_SECONDS } from './constants';
import { apiErrorSchema, displayNameSchema, tokenRequestSchema, tokenResponseSchema } from './api';

describe('displayNameSchema', () => {
  it('accepts normal names and trims them', () => {
    expect(displayNameSchema.parse('  Rahul  ')).toBe('Rahul');
    expect(displayNameSchema.parse('Zoë 山田')).toBe('Zoë 山田');
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['too long', 'x'.repeat(DISPLAY_NAME_MAX_LENGTH + 1)],
    ['control character', 'bad\u0007name'],
    ['C1 control character', 'bad\u0085name'],
    ['right-to-left override', 'evil‮txt'],
    ['isolate formatting character', 'a⁦b'],
    ['zero-width space', 'sam​'],
    ['zero-width joiner', 'a‍b'],
    ['newline', 'two\nlines'],
    ['not a string', 42],
  ])('rejects %s', (_name, value) => {
    expect(displayNameSchema.safeParse(value).success).toBe(false);
  });

  it('accepts a name of exactly the maximum length', () => {
    expect(displayNameSchema.safeParse('x'.repeat(DISPLAY_NAME_MAX_LENGTH)).success).toBe(true);
  });
});

describe('token schemas', () => {
  it('requires a display name in the request', () => {
    expect(tokenRequestSchema.safeParse({}).success).toBe(false);
    expect(tokenRequestSchema.safeParse({ displayName: 'A' }).success).toBe(true);
  });

  it('accepts ws and wss server URLs and rejects others', () => {
    expect(tokenResponseSchema.safeParse({ token: 't', url: 'ws://127.0.0.1:7880' }).success).toBe(
      true,
    );
    expect(
      tokenResponseSchema.safeParse({ token: 't', url: 'wss://live.example.com' }).success,
    ).toBe(true);
    expect(tokenResponseSchema.safeParse({ token: 't', url: 'http://x' }).success).toBe(false);
    expect(tokenResponseSchema.safeParse({ token: '', url: 'ws://x' }).success).toBe(false);
  });

  it('keeps the token lifetime at 15 minutes', () => {
    expect(TOKEN_TTL_SECONDS).toBe(900);
  });

  it('describes API errors with a code and a message', () => {
    expect(
      apiErrorSchema.safeParse({ error: { code: 'invalid_request', message: 'Invalid request.' } })
        .success,
    ).toBe(true);
    expect(apiErrorSchema.safeParse({ error: { code: 'other', message: 'x' } }).success).toBe(
      false,
    );
  });
});
