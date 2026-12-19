import { describe, expect, it } from 'vitest';
import { cameraRequestSchema, microphoneRequestSchema } from './rooms';

describe.each([
  ['microphoneRequestSchema', microphoneRequestSchema],
  ['cameraRequestSchema', cameraRequestSchema],
])('%s', (_name, schema) => {
  const guest = 'guest:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  it('accepts allow and block, for one person or everyone', () => {
    expect(schema.safeParse({ allowed: false }).success).toBe(true);
    expect(schema.safeParse({ identity: guest, allowed: true }).success).toBe(true);
  });
  it('refuses a missing flag, the old mute body and extra fields', () => {
    expect(schema.safeParse({}).success).toBe(false);
    expect(schema.safeParse({ muted: true }).success).toBe(false);
    expect(schema.safeParse({ allowed: true, extra: 1 }).success).toBe(false);
  });
});
