import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME } from '@hostbridge/shared';

const h = vi.hoisted(() => ({
  handler: undefined as undefined | ((r: { url: string }) => Promise<Response> | Response),
  schemes: undefined as unknown,
  fetched: [] as string[],
}));

vi.mock('electron', () => ({
  protocol: {
    registerSchemesAsPrivileged: (s: unknown) => (h.schemes = s),
    handle: (_scheme: string, fn: typeof h.handler) => (h.handler = fn),
  },
  net: {
    fetch: (url: string) => {
      h.fetched.push(url);
      return new Response('ok');
    },
  },
}));

import { registerAppProtocol, registerAppScheme } from './app-protocol';

describe('app protocol', () => {
  beforeEach(() => {
    h.fetched.length = 0;
    registerAppProtocol();
  });

  it('registers the scheme as standard and secure', () => {
    registerAppScheme();
    expect(h.schemes).toEqual([
      expect.objectContaining({
        scheme: APP_SCHEME,
        privileges: expect.objectContaining({ standard: true, secure: true }),
      }),
    ]);
  });

  it('serves files for the app host', async () => {
    const res = await h.handler?.({ url: `${APP_SCHEME}://${APP_HOST}/index.html` });
    expect(res?.status).toBe(200);
    expect(h.fetched[0]).toMatch(/^file:/);
    expect(h.fetched[0]).toMatch(/index\.html$/);
  });

  it('answers 404 for another host and fetches nothing', async () => {
    const res = await h.handler?.({ url: `${APP_SCHEME}://evil/index.html` });
    expect(res?.status).toBe(404);
    expect(h.fetched).toHaveLength(0);
  });

  it('answers 403 for path traversal and fetches nothing', async () => {
    const res = await h.handler?.({ url: `${APP_SCHEME}://${APP_HOST}/..%5c..%5csecret.txt` });
    expect(res?.status).toBe(403);
    expect(h.fetched).toHaveLength(0);
  });
});
