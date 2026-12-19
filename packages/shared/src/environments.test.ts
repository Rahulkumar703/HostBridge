import { describe, expect, it } from 'vitest';
import {
  checkServerAddressPayloadSchema,
  environmentStateSchema,
  serverAddressSchema,
  addServerPayloadSchema,
  checkServerPayloadSchema,
  MAX_SAVED_SERVERS,
  removeServerPayloadSchema,
  serverListResultSchema,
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

describe('server payloads', () => {
  it('checks a typed address or a known id, never null', () => {
    expect(checkServerAddressPayloadSchema.safeParse({ address: '100.64.0.5' }).success).toBe(true);
    expect(checkServerAddressPayloadSchema.safeParse({ address: null }).success).toBe(false);
    expect(checkServerPayloadSchema.safeParse({ serverId: 'builtin' }).success).toBe(true);
    expect(checkServerPayloadSchema.safeParse({ serverId: 'http://x' }).success).toBe(false);
  });

  it('adds with an explicit force flag and removes by id', () => {
    expect(addServerPayloadSchema.safeParse({ address: 'host', force: false }).success).toBe(true);
    expect(addServerPayloadSchema.safeParse({ address: 'host' }).success).toBe(false);
    expect(addServerPayloadSchema.safeParse({ address: 'http://x', force: true }).success).toBe(
      false,
    );
    expect(removeServerPayloadSchema.safeParse({ serverId: 'srv-0a1b2c3d' }).success).toBe(true);
    expect(removeServerPayloadSchema.safeParse({}).success).toBe(false);
  });

  it('caps the saved list', () => {
    const servers = Array.from({ length: MAX_SAVED_SERVERS + 1 }, (_, i) => ({
      id: `srv-${i}`,
      address: `10.0.0.${i}`,
    }));
    expect(
      serverListResultSchema.safeParse({ servers, selection: { serverId: 'builtin' } }).success,
    ).toBe(false);
    expect(
      serverListResultSchema.safeParse({
        servers: servers.slice(0, MAX_SAVED_SERVERS),
        selection: { serverId: 'builtin' },
      }).success,
    ).toBe(true);
  });
});

describe('environmentStateSchema', () => {
  const base = {
    builtin: { env: 'dev', apiUrl: 'http://127.0.0.1:8787', livekitUrl: 'ws://127.0.0.1:7880' },
    servers: [],
    customAllowed: true,
    selection: { serverId: 'builtin' },
    active: { serverId: 'builtin' },
  };
  it('accepts a state, checks saved addresses and requires the built-in server', () => {
    expect(environmentStateSchema.safeParse(base).success).toBe(true);
    expect(
      environmentStateSchema.safeParse({
        ...base,
        servers: [{ id: 'srv-1', address: '100.64.0.5' }],
      }).success,
    ).toBe(true);
    expect(
      environmentStateSchema.safeParse({ ...base, servers: [{ id: 'srv-1', address: 'http://x' }] })
        .success,
    ).toBe(false);
    const without: Record<string, unknown> = { ...base };
    delete without['builtin'];
    expect(environmentStateSchema.safeParse(without).success).toBe(false);
    expect(
      environmentStateSchema.safeParse({ ...base, selection: { apiId: 'dev', livekitId: 'dev' } })
        .success,
    ).toBe(false);
  });
});
