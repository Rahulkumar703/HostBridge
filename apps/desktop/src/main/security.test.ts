import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME } from '@hostbridge/shared';

const h = vi.hoisted(() => ({
  isPackaged: true,
  onRequest: undefined as undefined | ((...a: unknown[]) => void),
  onCheck: undefined as undefined | ((...a: unknown[]) => boolean),
  onHeaders: undefined as undefined | ((...a: unknown[]) => void),
  onCreated: undefined as undefined | ((...a: unknown[]) => void),
}));

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return h.isPackaged;
    },
    on: (_e: string, fn: (...a: unknown[]) => void) => {
      h.onCreated = fn;
    },
  },
  session: {
    defaultSession: {
      setPermissionRequestHandler: (fn: (...a: unknown[]) => void) => (h.onRequest = fn),
      setPermissionCheckHandler: (fn: (...a: unknown[]) => boolean) => (h.onCheck = fn),
      webRequest: { onHeadersReceived: (fn: (...a: unknown[]) => void) => (h.onHeaders = fn) },
    },
  },
}));

import { applySecurity } from './security';

const APP = `${APP_SCHEME}://${APP_HOST}/`;
const config = { connectOrigins: ['https://api.example.com'] } as never;

function ask(permission: string, requestingUrl: string): boolean {
  const cb = vi.fn();
  h.onRequest?.({}, permission, cb, { requestingUrl });
  return cb.mock.calls[0]?.[0] as boolean;
}

describe('applySecurity', () => {
  beforeEach(() => {
    h.isPackaged = true;
    vi.unstubAllEnvs();
    applySecurity(config);
  });

  it('grants only media and display-capture to the app origin', () => {
    expect(ask('media', APP)).toBe(true);
    expect(ask('display-capture', APP)).toBe(true);
    for (const p of ['geolocation', 'notifications', 'clipboard-read', 'midi', 'openExternal']) {
      expect(ask(p, APP)).toBe(false);
    }
  });

  it('grants notifications to the app origin only while the user setting is on (ADR-0029)', () => {
    let on = false;
    applySecurity(config, () => on);
    expect(ask('notifications', APP)).toBe(false);
    expect(h.onCheck?.({}, 'notifications', APP)).toBe(false);
    on = true;
    expect(ask('notifications', APP)).toBe(true);
    expect(h.onCheck?.({}, 'notifications', APP)).toBe(true);
    expect(ask('notifications', 'https://evil.example/')).toBe(false);
    expect(ask('geolocation', APP)).toBe(false);
    on = false;
    expect(ask('notifications', APP)).toBe(false);
  });

  it("grants nothing to the app's other pages, like the captions view", () => {
    const main = { id: 1 };
    applySecurity(
      config,
      () => true,
      undefined,
      (contents) => contents === (main as never),
    );
    const request = (contents: object, permission: string) => {
      const cb = vi.fn();
      h.onRequest?.(contents, permission, cb, { requestingUrl: APP });
      return cb.mock.calls[0]?.[0] as boolean;
    };
    expect(request(main, 'media')).toBe(true);
    expect(request({ id: 2 }, 'media')).toBe(false);
    expect(h.onCheck?.(main, 'media', APP)).toBe(true);
    expect(h.onCheck?.({ id: 2 }, 'media', APP)).toBe(false);
  });

  it('denies even allowed permissions for other origins', () => {
    expect(ask('media', 'https://evil.example/')).toBe(false);
    expect(ask('media', `${APP_SCHEME}://other/`)).toBe(false);
    expect(ask('media', 'not a url')).toBe(false);
    expect(ask('media', `https://${APP_HOST}/`)).toBe(false);
  });

  it('applies the same rule to permission checks', () => {
    expect(h.onCheck?.({}, 'media', APP)).toBe(true);
    expect(h.onCheck?.({}, 'geolocation', APP)).toBe(false);
    expect(h.onCheck?.({}, 'media', 'https://evil.example/')).toBe(false);
  });

  it('does not trust the dev server when packaged', () => {
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    applySecurity(config);
    expect(ask('media', 'http://localhost:5173/')).toBe(false);
  });

  it('trusts the dev server only when not packaged', () => {
    h.isPackaged = false;
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    applySecurity(config);
    expect(ask('media', 'http://localhost:5173/')).toBe(true);
    expect(ask('media', 'http://localhost:5174/')).toBe(false);
  });

  it('adds the CSP header only to app pages', () => {
    const cb = vi.fn();
    h.onHeaders?.({ url: APP, responseHeaders: { a: ['1'] } }, cb);
    const headers = cb.mock.calls[0]?.[0].responseHeaders;
    expect(headers['Content-Security-Policy'][0]).toContain('https://api.example.com');
    expect(headers.a).toEqual(['1']);

    const cb2 = vi.fn();
    h.onHeaders?.({ url: 'https://evil.example/', responseHeaders: { a: ['1'] } }, cb2);
    expect(cb2.mock.calls[0]?.[0].responseHeaders['Content-Security-Policy']).toBeUndefined();
  });

  it('blocks untrusted navigation and every new window', () => {
    const handlers = new Map<string, (e: unknown) => void>();
    let openHandler: (() => unknown) | undefined;
    h.onCreated?.(
      {},
      {
        on: (name: string, fn: (e: unknown) => void) => handlers.set(name, fn),
        setWindowOpenHandler: (fn: () => unknown) => (openHandler = fn),
      },
    );
    expect([...handlers.keys()].sort()).toEqual(
      ['will-frame-navigate', 'will-navigate', 'will-redirect'].sort(),
    );
    for (const fn of handlers.values()) {
      const bad = { url: 'https://evil.example/', preventDefault: vi.fn() };
      fn(bad);
      expect(bad.preventDefault).toHaveBeenCalled();
      const good = { url: APP, preventDefault: vi.fn() };
      fn(good);
      expect(good.preventDefault).not.toHaveBeenCalled();
    }
    expect(openHandler?.()).toEqual({ action: 'deny' });
  });

  it('gives browser session contents their own rules and leaves all others locked', () => {
    const website = { session: 'browser' };
    const guard = vi.fn();
    applySecurity(config, undefined, {
      owns: (contents) => (contents as unknown) === website,
      guard,
    });
    h.onCreated?.({}, website);
    expect(guard).toHaveBeenCalledWith(website);

    // Same address as a website, but not in the browser session: locked like before.
    const handlers = new Map<string, (e: unknown) => void>();
    let openHandler: (() => unknown) | undefined;
    h.onCreated?.(
      {},
      {
        on: (name: string, fn: (e: unknown) => void) => handlers.set(name, fn),
        setWindowOpenHandler: (fn: () => unknown) => (openHandler = fn),
        getURL: () => 'https://chatgpt.com/',
      },
    );
    expect(guard).toHaveBeenCalledTimes(1);
    expect(handlers.size).toBe(3);
    const event = { url: 'https://chatgpt.com/', preventDefault: vi.fn() };
    handlers.get('will-navigate')?.(event);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(openHandler?.()).toEqual({ action: 'deny' });
  });
});
