import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME, HISTORY_IPC } from '@hostbridge/shared';

type Handler = (event: unknown, payload?: unknown) => Promise<unknown>;
const h = vi.hoisted(() => ({
  handlers: new Map<string, Handler>(),
  writeText: vi.fn(),
  save: vi.fn(),
}));

vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => 'C:/tmp/hb-history-ipc', on: vi.fn() },
  clipboard: { writeText: (t: string) => h.writeText(t) },
  dialog: { showSaveDialog: (...a: unknown[]) => h.save(...a) },
  ipcMain: { handle: (c: string, fn: Handler) => h.handlers.set(c, fn) },
}));

import { createHistoryService, registerHistoryIpc } from './ipc';

const CODE = 'ABCDEFGHJK';
const mainFrame = { origin: `${APP_SCHEME}://${APP_HOST}` };
const webContents = { mainFrame, send: vi.fn() };
const win = { webContents, isDestroyed: () => false } as never;
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;
const good = { sender: webContents, senderFrame: mainFrame };
const call = (channel: string, event: unknown, payload?: unknown) => {
  const fn = h.handlers.get(channel);
  if (!fn) throw new Error(`no handler ${channel}`);
  return fn(event, payload);
};
const safe = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (p: string) => Buffer.from(`enc:${p}`),
  decryptStringAsync: async (b: Buffer) => ({
    result: b.toString().slice(4),
    shouldReEncrypt: false,
  }),
};
const entry = { t: Date.now(), kind: 'line', who: 'A', src: 'mic', text: 'hi' };
const prefsOn = {
  autoCopyLines: false,
  autoCopyAnswers: false,
  saveHistory: true,
  historyNoticeAccepted: true,
};

let dir: string;
let service: ReturnType<typeof createHistoryService>;

beforeEach(async () => {
  h.handlers.clear();
  h.writeText.mockClear();
  dir = await mkdtemp(join(tmpdir(), 'hb-history-ipc-'));
  service = createHistoryService(join(dir, 'history'), safe, log);
  registerHistoryIpc(win, log, service, join(dir, 'window-settings.json'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('history IPC', () => {
  it('registers every history channel', () => {
    expect([...h.handlers.keys()].sort()).toEqual(Object.values(HISTORY_IPC).sort());
  });

  it('rejects every channel for an untrusted sender', async () => {
    const bad = [
      { sender: {}, senderFrame: mainFrame },
      { sender: webContents, senderFrame: { origin: 'https://evil.example' } },
      { sender: webContents, senderFrame: { origin: mainFrame.origin } },
    ];
    for (const channel of Object.values(HISTORY_IPC)) {
      for (const event of bad) {
        await expect(call(channel, event, {})).rejects.toThrow();
      }
    }
  });

  it('rejects oversized and malformed payloads', async () => {
    service.setAccount('acc');
    const many = Array.from({ length: 51 }, () => entry);
    await expect(
      call(HISTORY_IPC.append, good, { code: CODE, session: 's', entries: many }),
    ).rejects.toThrow();
    await expect(
      call(HISTORY_IPC.append, good, {
        code: CODE,
        session: 's',
        entries: [{ ...entry, text: 'x'.repeat(4001) }],
      }),
    ).rejects.toThrow();
    await expect(call(HISTORY_IPC.get, good, { code: 'nope' })).rejects.toThrow();
    await expect(call(HISTORY_IPC.get, good, { code: CODE, account: 'x' })).resolves.toBeDefined();
  });

  it('saves nothing while history is off, or without notice, or signed out', async () => {
    const payload = { code: CODE, session: 's', entries: [entry] };
    service.setAccount('acc');
    await call(HISTORY_IPC.append, good, payload);
    expect(await call(HISTORY_IPC.get, good, { code: CODE })).toEqual([]);
    await expect(
      call(HISTORY_IPC.setSubtitlePrefs, good, { ...prefsOn, historyNoticeAccepted: false }),
    ).rejects.toThrow();
    await call(HISTORY_IPC.setSubtitlePrefs, good, prefsOn);
    service.setAccount(null);
    await call(HISTORY_IPC.append, good, payload);
    service.setAccount('acc');
    expect(await call(HISTORY_IPC.get, good, { code: CODE })).toEqual([]);
  });

  it('appends, copies in main, deletes, and deletes the account history at sign-out', async () => {
    service.setAccount('acc');
    await call(HISTORY_IPC.setSubtitlePrefs, good, prefsOn);
    await call(HISTORY_IPC.append, good, { code: CODE, session: 's', entries: [entry] });
    expect(await call(HISTORY_IPC.summary, good, { code: CODE })).toMatchObject({ count: 1 });
    expect(await call(HISTORY_IPC.copy, good, { code: CODE })).toEqual({ count: 1 });
    expect(h.writeText).toHaveBeenCalledWith(expect.stringContaining('A: hi'));
    await call(HISTORY_IPC.prune, good, { liveCodes: [] });
    expect(await call(HISTORY_IPC.get, good, { code: CODE })).toEqual([]);
    await call(HISTORY_IPC.append, good, { code: CODE, session: 's', entries: [entry] });
    await service.signedOut();
    service.setAccount('acc');
    expect(await call(HISTORY_IPC.get, good, { code: CODE })).toEqual([]);
  });

  it('exports only after the save dialog and not when cancelled', async () => {
    service.setAccount('acc');
    await call(HISTORY_IPC.setSubtitlePrefs, good, prefsOn);
    await call(HISTORY_IPC.append, good, { code: CODE, session: 's', entries: [entry] });
    h.save.mockResolvedValueOnce({ canceled: true });
    expect(await call(HISTORY_IPC.export, good, { code: CODE })).toMatchObject({ saved: false });
    const out = join(dir, 'out.txt');
    h.save.mockResolvedValueOnce({ canceled: false, filePath: out });
    expect(await call(HISTORY_IPC.export, good, { code: CODE })).toMatchObject({ saved: true });
    const { readFile } = await import('node:fs/promises');
    expect(await readFile(out, 'utf8')).toContain('A: hi');
  });

  it('prefs read as all off by default', async () => {
    expect(await call(HISTORY_IPC.getSubtitlePrefs, good)).toEqual({
      autoCopyLines: false,
      autoCopyAnswers: false,
      saveHistory: false,
      historyNoticeAccepted: false,
    });
  });
});
