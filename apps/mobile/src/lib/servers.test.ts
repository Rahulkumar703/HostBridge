import { describe, expect, it } from 'vitest';
import { addServer, apiUrlFor, checkHealth, parseSavedServers, serverIdFor } from './servers';

describe('servers', () => {
  it('builds the API address with the default or a given port', () => {
    expect(apiUrlFor('100.64.0.5')).toBe('http://100.64.0.5:8787');
    expect(apiUrlFor('my-pc.tail1234.ts.net:9000')).toBe('http://my-pc.tail1234.ts.net:9000');
    expect(apiUrlFor('http://evil.com')).toBeNull();
    expect(apiUrlFor('host:99999')).toBeNull();
  });

  it('adds valid servers, refuses duplicates and bad addresses', () => {
    const first = addServer([], '100.64.0.5');
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.added.id).toBe(serverIdFor('100.64.0.5'));
    expect(addServer(first.servers, '100.64.0.5')).toEqual({ ok: false, reason: 'duplicate' });
    expect(addServer(first.servers, 'bad address!')).toEqual({ ok: false, reason: 'invalid' });
  });

  it('stops at 10 servers', () => {
    let list = [] as ReturnType<typeof parseSavedServers>;
    for (let i = 1; i <= 10; i++) {
      const r = addServer(list, `10.0.0.${i}`);
      if (r.ok) list = r.servers;
    }
    expect(list).toHaveLength(10);
    expect(addServer(list, '10.0.0.11')).toEqual({ ok: false, reason: 'full' });
  });

  it('drops garbage when reading stored text', () => {
    expect(parseSavedServers(null)).toEqual([]);
    expect(parseSavedServers('{nope')).toEqual([]);
    const stored = JSON.stringify([{ address: '100.1.1.1' }, { address: 5 }, { address: '' }]);
    expect(parseSavedServers(stored).map((s) => s.address)).toEqual(['100.1.1.1']);
  });

  it('health is true only for status ok', async () => {
    const ok = (async () => new Response(JSON.stringify({ status: 'ok' }))) as typeof fetch;
    const bad = (async () => new Response(JSON.stringify({ status: 'no' }))) as typeof fetch;
    const down = (async () => {
      throw new Error('x');
    }) as typeof fetch;
    expect(await checkHealth('http://a:1', ok)).toBe(true);
    expect(await checkHealth('http://a:1', bad)).toBe(false);
    expect(await checkHealth('http://a:1', down)).toBe(false);
  });
});
