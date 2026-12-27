import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_HOST, APP_SCHEME, DEFAULT_SUBTITLE_PREFS, HISTORY_IPC } from '@hostbridge/shared';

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
  subtitleOthers: true,
  subtitleOthersScreen: true,
  subtitleMyVoice: false,
  subtitleMySound: false,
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

  it('saves from the start, and nothing once it is off, or without notice, or signed out', async () => {
    const payload = { code: CODE, session: 's', entries: [entry] };
    service.setAccount('acc');
    await call(HISTORY_IPC.append, good, payload);
    expect(await call(HISTORY_IPC.get, good, { code: CODE })).toEqual([entry]);
    await call(HISTORY_IPC.delete, good, { code: CODE });
    await call(HISTORY_IPC.setSubtitlePrefs, good, { ...prefsOn, saveHistory: false });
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

  it('still keeps answer entries of older versions, with their question link', async () => {
    service.setAccount('acc');
    const answer = { ...entry, kind: 'answer', q: 'Why?', qid: 7, qt: 1234 };
    await call(HISTORY_IPC.setSubtitlePrefs, good, prefsOn);
    await call(HISTORY_IPC.append, good, { code: CODE, session: 's', entries: [entry, answer] });
    const saved = (await call(HISTORY_IPC.get, good, { code: CODE })) as { qid?: number }[];
    expect(saved).toHaveLength(2);
    expect(saved[1]?.qid).toBe(7);
  });

  it('appends, copies in main, deletes, and deletes the account history at sign-out', async () => {
    service.setAccount('acc');
    await call(HISTORY_IPC.setSubtitlePrefs, good, prefsOn);
    await call(HISTORY_IPC.append, good, { code: CODE, session: 's', entries: [entry] });
    expect(await call(HISTORY_IPC.summary, good, { code: CODE })).toMatchObject({ count: 1 });
    expect(await call(HISTORY_IPC.copy, good, { code: CODE })).toEqual({ count: 1 });
    expect(h.writeText).toHaveBeenCalledWith(expect.stringContaining('A (mic): hi'));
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
    expect(await readFile(out, 'utf8')).toContain('A (mic): hi');
    expect(h.save.mock.calls.at(-1)?.[1]).toMatchObject({
      defaultPath: expect.stringMatching(/hostbridge-room-ABCDEFGHJK\.txt$/),
    });
  });

  it('lists, copies, exports and deletes one session only', async () => {
    service.setAccount('acc');
    await call(HISTORY_IPC.setSubtitlePrefs, good, prefsOn);
    const a = { ...entry, t: Date.now() - 5000, text: 'first' };
    const b = { ...entry, t: Date.now() - 1000, text: 'second' };
    await call(HISTORY_IPC.append, good, { code: CODE, session: 'a', entries: [a] });
    await call(HISTORY_IPC.append, good, { code: CODE, session: 'b', entries: [b] });
    const list = (await call(HISTORY_IPC.sessions, good, { code: CODE })) as { session: string }[];
    expect(list.map((x) => x.session)).toEqual(['b', 'a']);
    expect(await call(HISTORY_IPC.get, good, { code: CODE, session: 'a' })).toEqual([a]);
    expect(await call(HISTORY_IPC.copy, good, { code: CODE, session: 'b' })).toEqual({ count: 1 });
    const text = h.writeText.mock.calls.at(-1)?.[0] as string;
    expect(text).not.toContain('Meeting started');
    expect(text).toContain('second');
    expect(text).not.toContain('first');
    const out = join(dir, 'one.txt');
    h.save.mockResolvedValueOnce({ canceled: false, filePath: out });
    await call(HISTORY_IPC.export, good, { code: CODE, session: 'a' });
    expect(h.save.mock.calls.at(-1)?.[1]).toMatchObject({
      defaultPath: expect.stringMatching(/hostbridge-room-ABCDEFGHJK-\d{8}-\d{4}\.txt$/),
    });
    await call(HISTORY_IPC.delete, good, { code: CODE, session: 'a' });
    expect(await call(HISTORY_IPC.get, good, { code: CODE })).toEqual([b]);
    expect(await call(HISTORY_IPC.summary, good, { code: CODE })).toMatchObject({ count: 1 });
    await call(HISTORY_IPC.delete, good, { code: CODE });
    expect(await call(HISTORY_IPC.get, good, { code: CODE })).toEqual([]);
    await expect(call(HISTORY_IPC.sessions, good, { code: 'bad' })).rejects.toThrow();
  });

  it('prefs read as the defaults when none are saved', async () => {
    expect(await call(HISTORY_IPC.getSubtitlePrefs, good)).toEqual(DEFAULT_SUBTITLE_PREFS);
  });
});
