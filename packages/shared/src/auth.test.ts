import { describe, expect, it } from 'vitest';
import {
  authResponseSchema,
  emailSchema,
  loginRequestSchema,
  passwordSchema,
  refreshRequestSchema,
  registerRequestSchema,
} from './auth';

describe('emailSchema', () => {
  it('trims and lower-cases', () => {
    expect(emailSchema.parse('  Rahul@Example.COM ')).toBe('rahul@example.com');
  });

  it.each(['', 'nope', 'a@', '@b.com', 'a b@c.com', `${'x'.repeat(250)}@e.com`])(
    'rejects %s',
    (value) => {
      expect(emailSchema.safeParse(value).success).toBe(false);
    },
  );
});

describe('passwordSchema', () => {
  it('accepts a long password, with no composition rules', () => {
    expect(passwordSchema.safeParse('correct horse battery').success).toBe(true);
    expect(passwordSchema.safeParse('aaaaaaaaaa').success).toBe(true);
  });

  it('rejects short and absurdly long passwords', () => {
    expect(passwordSchema.safeParse('short').success).toBe(false);
    expect(passwordSchema.safeParse('x'.repeat(129)).success).toBe(false);
    expect(passwordSchema.safeParse('x'.repeat(128)).success).toBe(true);
  });
});

describe('request schemas', () => {
  it('validates a registration', () => {
    const parsed = registerRequestSchema.parse({
      email: 'A@B.COM',
      password: 'a long enough password',
      displayName: ' Rahul ',
    });
    expect(parsed).toEqual({
      email: 'a@b.com',
      password: 'a long enough password',
      displayName: 'Rahul',
    });
  });

  it('rejects a registration with an impersonating name', () => {
    const result = registerRequestSchema.safeParse({
      email: 'a@b.com',
      password: 'a long enough password',
      displayName: 'evil‮txt',
    });
    expect(result.success).toBe(false);
  });

  it('sign-in accepts any non-empty password (rules apply at registration)', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@b.com', password: 'x' }).success).toBe(true);
    expect(loginRequestSchema.safeParse({ email: 'a@b.com', password: '' }).success).toBe(false);
  });

  it('checks the refresh token shape', () => {
    expect(refreshRequestSchema.safeParse({ refreshToken: 'x'.repeat(43) }).success).toBe(true);
    expect(refreshRequestSchema.safeParse({ refreshToken: 'short' }).success).toBe(false);
  });

  it('describes an auth response', () => {
    expect(
      authResponseSchema.safeParse({
        accessToken: 'jwt',
        refreshToken: 'r'.repeat(43),
        user: { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', email: 'a@b.com', displayName: 'A' },
      }).success,
    ).toBe(true);
  });
});
