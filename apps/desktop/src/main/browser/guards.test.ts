import { describe, expect, it, vi } from 'vitest';
import { browserWebPreferences, guardBrowserContents } from './guards';
import { fixPage, NO_DRAG_CSS } from './page-fixes';

type Handler = (...a: unknown[]) => unknown;

function guarded(canOpen = true) {
  const handlers: Record<string, Handler> = {};
  let openHandler: Handler = () => undefined;
  const deps = {
    canOpenPopup: () => canOpen,
    popupOptions: () => ({ show: false }),
    adoptPopup: vi.fn(),
    log: vi.fn(),
  };
  guardBrowserContents(
    {
      on: (name: string, fn: Handler) => (handlers[name] = fn),
      setWindowOpenHandler: (fn: Handler) => (openHandler = fn),
    } as never,
    deps,
  );
  const navigate = (name: string, url: string, isMainFrame = true): boolean => {
    const event = { url, isMainFrame, preventDefault: vi.fn() };
    handlers[name]?.(event);
    return event.preventDefault.mock.calls.length === 0;
  };
  return { handlers, deps, navigate, open: (url: string) => openHandler({ url }) };
}

describe('browser guards', () => {
  it.each(['will-navigate', 'will-redirect', 'will-frame-navigate'])(
    '%s allows only http and https',
    (name) => {
      const { navigate } = guarded();
      expect(navigate(name, 'https://example.com/')).toBe(true);
      expect(navigate(name, 'http://127.0.0.1:3000/')).toBe(true);
      for (const url of ['file:///c:/x', 'app://hostbridge/', 'hostbridge://join/A', 'data:,x']) {
        expect(navigate(name, url), url).toBe(false);
      }
    },
  );

  it('lets sub-frames, not main frames, start empty', () => {
    const { navigate } = guarded();
    expect(navigate('will-frame-navigate', 'about:blank', false)).toBe(true);
    expect(navigate('will-frame-navigate', 'about:srcdoc', false)).toBe(true);
    expect(navigate('will-frame-navigate', 'about:blank', true)).toBe(false);
    expect(navigate('will-frame-navigate', 'file:///x', false)).toBe(false);
  });

  it('opens only web or empty pop-ups, hidden until adopted', () => {
    const { open, deps, handlers } = guarded();
    const allowed = { action: 'allow', overrideBrowserWindowOptions: { show: false } };
    expect(open('https://accounts.example.com/')).toEqual(allowed);
    expect(open('about:blank')).toEqual(allowed);
    for (const url of ['file:///x', 'app://hostbridge/', 'mailto:a@b.c', 'javascript:1']) {
      expect(open(url), url).toEqual({ action: 'deny' });
    }
    const popup = {};
    handlers['did-create-window']?.(popup, { url: 'https://a.example/' });
    expect(deps.adoptPopup).toHaveBeenCalledWith(popup, 'https://a.example/');
  });

  it('refuses a pop-up when browser mode cannot take one', () => {
    expect(guarded(false).open('https://example.com/')).toEqual({ action: 'deny' });
  });

  it('lets a page unload and never picks a Bluetooth device', () => {
    const { handlers } = guarded();
    const unload = { preventDefault: vi.fn() };
    handlers['will-prevent-unload']?.(unload);
    expect(unload.preventDefault).toHaveBeenCalled();
    const bluetooth = { preventDefault: vi.fn() };
    const callback = vi.fn();
    handlers['select-bluetooth-device']?.(bluetooth, [], callback);
    expect(bluetooth.preventDefault).toHaveBeenCalled();
    expect(callback).toHaveBeenCalledWith('');
  });

  it('refuses a webview and keeps a page from moving or resizing windows', () => {
    const { handlers } = guarded();
    for (const name of ['will-attach-webview', 'content-bounds-updated']) {
      const event = { preventDefault: vi.fn() };
      handlers[name]?.(event);
      expect(event.preventDefault, name).toHaveBeenCalled();
    }
  });

  it('never logs an address', () => {
    const { navigate, open, deps } = guarded();
    navigate('will-navigate', 'file:///secret');
    open('app://secret');
    expect(JSON.stringify(deps.log.mock.calls)).not.toContain('secret');
  });

  it('keeps pages sandboxed with no Node and no preload', () => {
    expect(browserWebPreferences(true)).toEqual({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      webSecurity: true,
      safeDialogs: true,
      devTools: false,
    });
  });
});

describe('page fixes', () => {
  it('turns off drag areas and allows pinch zoom for every document, errors ignored', () => {
    const { handlers } = guarded();
    const contents = {
      insertCSS: vi.fn(() => Promise.reject(new Error('gone'))),
      setVisualZoomLevelLimits: vi.fn(() => Promise.resolve()),
    };
    const fixed: Record<string, () => void> = {};
    fixPage({ ...contents, on: (name: string, fn: () => void) => (fixed[name] = fn) } as never);
    expect(handlers['did-navigate']).toBeDefined(); // the guard applies them
    fixed['did-navigate']?.();
    fixed['dom-ready']?.();
    expect(contents.insertCSS).toHaveBeenCalledWith(NO_DRAG_CSS, { cssOrigin: 'user' });
    expect(contents.setVisualZoomLevelLimits).toHaveBeenCalledWith(1, 5);
    expect(contents.insertCSS).toHaveBeenCalledTimes(2);
  });
});
