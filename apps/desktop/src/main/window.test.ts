import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME, DEFAULT_SETTINGS } from '@hostbridge/shared';

const h = vi.hoisted(() => ({
  isPackaged: true,
  options: undefined as undefined | Record<string, unknown>,
  calls: [] as string[],
  once: undefined as undefined | [string, () => void],
  loaded: [] as string[],
}));

vi.mock('electron', () => {
  class BrowserWindow {
    webContents = { on: vi.fn() };
    constructor(o: Record<string, unknown>) {
      h.options = o;
    }
    removeMenu = () => h.calls.push('removeMenu');
    setContentProtection = (v: boolean) => h.calls.push(`protect:${v}`);
    setOpacity = (v: number) => h.calls.push(`opacity:${v}`);
    show = () => h.calls.push('show');
    once = (e: string, fn: () => void) => {
      h.calls.push(`once:${e}`);
      h.once = [e, fn];
    };
    loadURL = (u: string) => {
      h.loaded.push(u);
      return Promise.resolve();
    };
  }
  return {
    app: {
      get isPackaged() {
        return h.isPackaged;
      },
    },
    BrowserWindow,
    Menu: { buildFromTemplate: vi.fn() },
  };
});

import { createMainWindow, loadMainWindow } from './window';

describe('createMainWindow', () => {
  beforeEach(() => {
    h.calls.length = 0;
    h.loaded.length = 0;
    h.isPackaged = true;
    vi.unstubAllEnvs();
  });

  it('keeps the secure web preferences', () => {
    createMainWindow();
    expect(h.options?.['webPreferences']).toMatchObject({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: false,
    });
  });

  it('is hidden at first, with no tray-like hiding flags beyond the product rules', () => {
    createMainWindow();
    expect(h.options?.['show']).toBe(false);
    expect(h.options?.['frame']).toBe(false);
  });

  it('applies capture exclusion and opacity before showing', () => {
    createMainWindow(0.8);
    expect(h.calls).toContain(`protect:${DEFAULT_SETTINGS.contentProtection}`);
    expect(h.calls).toContain('opacity:0.8');
    expect(h.calls.indexOf('show')).toBe(-1);
    h.once?.[1]();
    expect(h.once?.[0]).toBe('ready-to-show');
    expect(h.calls.at(-1)).toBe('show');
  });

  it('enables devtools only when not packaged', () => {
    h.isPackaged = false;
    createMainWindow();
    expect(h.options?.['webPreferences']).toMatchObject({ devTools: true });
  });
});

describe('loadMainWindow', () => {
  beforeEach(() => {
    h.loaded.length = 0;
    vi.unstubAllEnvs();
  });

  it('loads the app scheme when packaged, ignoring the dev URL', () => {
    h.isPackaged = true;
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    loadMainWindow(createMainWindow());
    expect(h.loaded).toEqual([`${APP_SCHEME}://${APP_HOST}/`]);
  });

  it('loads the dev server when not packaged', () => {
    h.isPackaged = false;
    vi.stubEnv('ELECTRON_RENDERER_URL', 'http://localhost:5173');
    loadMainWindow(createMainWindow());
    expect(h.loaded).toEqual(['http://localhost:5173']);
  });
});
