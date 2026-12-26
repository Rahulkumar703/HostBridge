import { describe, expect, it, vi } from 'vitest';
import { BROWSER_PARTITION, browserUserAgent, createBrowserSession } from './session';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  '@hostbridgedesktop/1.7.2 Chrome/150.0.0.0 Electron/45.5.0 Safari/537.36';

function fakeSession() {
  const handlers: Record<string, (...a: never[]) => unknown> = {};
  const ses = {
    getUserAgent: () => UA,
    setUserAgent: vi.fn(),
    setPermissionRequestHandler: (fn: never) => (handlers['request'] = fn),
    setPermissionCheckHandler: (fn: never) => (handlers['check'] = fn),
    setDevicePermissionHandler: (fn: never) => (handlers['device'] = fn),
    on: (name: string, fn: never) => (handlers[name] = fn),
  };
  return { ses, handlers: handlers as Record<string, (...a: unknown[]) => unknown> };
}

describe('browser session', () => {
  it('is not created until asked, and owns nothing before that', () => {
    const fromPartition = vi.fn();
    const session = createBrowserSession({ fromPartition, log: vi.fn(), allows: () => false });
    expect(session.owns({ session: undefined })).toBe(false);
    expect(session.owns({ session: {} })).toBe(false);
    expect(fromPartition).not.toHaveBeenCalled();
  });

  it('is set up once and recognises only its own contents', () => {
    const { ses } = fakeSession();
    const fromPartition = vi.fn(() => ses as never);
    const session = createBrowserSession({ fromPartition, log: vi.fn(), allows: () => false });
    expect(session.get()).toBe(ses);
    session.get();
    expect(fromPartition).toHaveBeenCalledTimes(1);
    expect(fromPartition).toHaveBeenCalledWith(BROWSER_PARTITION);
    expect(ses.setUserAgent).toHaveBeenCalledTimes(1);
    expect(session.owns({ session: ses })).toBe(true);
    expect(session.owns({ session: {} })).toBe(false);
  });

  it('denies every permission and device and cancels downloads', () => {
    const { ses, handlers } = fakeSession();
    const allows = vi.fn((_c: unknown, permission: string) => permission === 'ok');
    createBrowserSession({ fromPartition: () => ses as never, log: vi.fn(), allows }).get();
    for (const permission of ['media', 'notifications', 'openExternal', 'clipboard-read']) {
      const callback = vi.fn();
      handlers['request']?.('c', permission, callback, { isMainFrame: true, requestingUrl: 'u' });
      expect(callback).toHaveBeenCalledWith(false);
    }
    const granted = vi.fn();
    handlers['request']?.('c', 'ok', granted, { isMainFrame: true, requestingUrl: 'u' });
    expect(granted).toHaveBeenCalledWith(true);
    // Both handlers ask the same rule; a check without a URL falls back to the origin.
    expect(handlers['check']?.('c', 'media', 'https://o', { isMainFrame: false })).toBe(false);
    expect(allows).toHaveBeenLastCalledWith('c', 'media', false, 'https://o');
    expect(handlers['device']?.()).toBe(false);
    const event = { preventDefault: vi.fn() };
    handlers['will-download']?.(event);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it('removes the Electron and app products from the user agent', () => {
    const clean = browserUserAgent(UA);
    expect(clean).not.toMatch(/Electron|hostbridge/i);
    expect(clean).toContain('(KHTML, like Gecko) Chrome/150.0.0.0 Safari/537.36');
  });
});
