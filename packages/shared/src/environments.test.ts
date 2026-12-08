import { describe, expect, it } from 'vitest';
import {
  checkServerAddressPayloadSchema,
  environmentStateSchema,
  serverAddressSchema,
  setServerAddressPayloadSchema,
} from './environments';

describe('serverAddressSchema', () => {
  it.each(['100.64.0.5', '100.64.0.5:8787', 'host-name', 'my.host.example:1'])(
    'accepts %s',
    (v) => {
      expect(serverAddressSchema.parse(v)).toBe(v);
    },
  );

  it('trims surrounding spaces', () => {
    expect(serverAddressSchema.parse('  100.64.0.5 ')).toBe('100.64.0.5');
  });

  it.each([
    'http://x',
    'ws://x',
    'a b',
    'user:pw@host',
    'user@host',
    'host/path',
    'host?x=1',
    '',
    '   ',
    '-host',
    'host-',
    'host:',
    'host:123456',
    'host:abc',
    'a'.repeat(121),
  ])('rejects %j', (v) => {
    expect(serverAddressSchema.safeParse(v).success).toBe(false);
  });
});

describe('server address payloads', () => {
  it('lets set take null (back to the list) but not check', () => {
    expect(setServerAddressPayloadSchema.safeParse({ address: null }).success).toBe(true);
    expect(checkServerAddressPayloadSchema.safeParse({ address: null }).success).toBe(false);
    expect(setServerAddressPayloadSchema.safeParse({}).success).toBe(false);
  });
});

describe('environmentStateSchema', () => {
  const base = {
    choices: [],
    customAddress: null,
    customAllowed: true,
    selection: { apiId: 'dev', livekitId: 'dev' },
    active: { apiId: 'dev', livekitId: 'dev' },
    buildEnv: 'dev',
  };
  it('requires customAddress and customAllowed and checks the address', () => {
    expect(environmentStateSchema.safeParse(base).success).toBe(true);
    expect(environmentStateSchema.safeParse({ ...base, customAddress: '100.64.0.5' }).success).toBe(
      true,
    );
    expect(environmentStateSchema.safeParse({ ...base, customAddress: 'http://x' }).success).toBe(
      false,
    );
    const without: Record<string, unknown> = { ...base };
    delete without['customAllowed'];
    expect(environmentStateSchema.safeParse(without).success).toBe(false);
  });
});
