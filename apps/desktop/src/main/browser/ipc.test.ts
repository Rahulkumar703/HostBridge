import { describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME, BROWSER_IPC } from '@hostbridge/shared';

type Handler = (event: unknown, payload?: unknown) => Promise<unknown>;
const h = vi.hoisted(() => ({ handlers: new Map<string, Handler>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true },
  ipcMain: { handle: (c: string, fn: Handler) => h.handlers.set(c, fn) },
}));

import { registerBrowserIpc } from './ipc';

const origin = `${APP_SCHEME}://${APP_HOST}`;
const mainFrame = { origin };
const webContents = { mainFrame };

describe('browser IPC', () => {
  const browser = { setCaptions: vi.fn() };
  registerBrowserIpc({ webContents } as never, browser as never);
  const call = (event: unknown, payload: unknown) =>
    h.handlers.get(BROWSER_IPC.setCaptions)?.(event, payload) as Promise<unknown>;

  it('refuses the captions view, which is an app page but not the app window', async () => {
    const frame = { origin };
    const captionsView = { sender: { mainFrame: frame }, senderFrame: frame };
    await expect(call(captionsView, null)).rejects.toThrow('Untrusted IPC sender');
    expect(browser.setCaptions).not.toHaveBeenCalled();
  });

  it('checks the captions before using them', async () => {
    const good = { sender: webContents, senderFrame: mainFrame };
    await expect(call(good, { rows: [] })).rejects.toThrow();
    await call(good, null);
    expect(browser.setCaptions).toHaveBeenCalledWith(null);
  });
});
