import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ANSWER_CONTEXT_LIMITS, ANSWER_IPC, APP_HOST, APP_SCHEME } from '@hostbridge/shared';

type Handler = (event: unknown, payload?: unknown) => Promise<unknown>;
const h = vi.hoisted(() => ({ handlers: new Map<string, Handler>() }));

vi.mock('electron', () => ({
  app: { isPackaged: true, getPath: () => 'C:/tmp/hb-answers-ipc', on: vi.fn() },
  net: { fetch: vi.fn() },
  safeStorage: {
    isAsyncEncryptionAvailable: async () => false,
    encryptStringAsync: async () => Buffer.alloc(0),
    decryptStringAsync: async () => ({ result: '', shouldReEncrypt: false }),
  },
  ipcMain: { handle: (c: string, fn: Handler) => h.handlers.set(c, fn) },
}));

import { registerAnswersIpc } from './ipc';

const mainFrame = { origin: `${APP_SCHEME}://${APP_HOST}` };
const webContents = { mainFrame, send: vi.fn() };
const win = { webContents, isDestroyed: () => false } as never;
const log = { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } as never;
const subtitles = { setAnswering: vi.fn() } as never;
const good = { sender: webContents, senderFrame: mainFrame };
const call = (channel: string, event: unknown, payload?: unknown) => {
  const fn = h.handlers.get(channel);
  if (!fn) throw new Error(`no handler ${channel}`);
  return fn(event, payload);
};

const REQUEST_CHANNELS = Object.entries(ANSWER_IPC)
  .filter(([name]) => name !== 'event')
  .map(([, channel]) => channel);

describe('answers IPC', () => {
  beforeEach(() => {
    h.handlers.clear();
    registerAnswersIpc(win, log, subtitles);
  });

  it('registers every request channel and not the event channel', () => {
    expect([...h.handlers.keys()].sort()).toEqual([...REQUEST_CHANNELS].sort());
  });

  it('rejects every channel for an untrusted sender', async () => {
    const other = { sender: {}, senderFrame: mainFrame };
    const foreign = { sender: webContents, senderFrame: { origin: 'https://evil.example' } };
    const subFrame = { sender: webContents, senderFrame: { origin: mainFrame.origin } };
    for (const channel of REQUEST_CHANNELS) {
      for (const event of [other, foreign, subFrame, { sender: webContents, senderFrame: null }]) {
        await expect(call(channel, event), channel).rejects.toThrow('Untrusted IPC sender');
      }
    }
  });

  it('rejects bad payloads before any work', async () => {
    const bad: [string, unknown][] = [
      [ANSWER_IPC.setSettings, { settings: { enabled: true }, confirmed: true }],
      [ANSWER_IPC.setSettings, 'x'],
      [
        ANSWER_IPC.setContext,
        {
          introduction: 'x'.repeat(ANSWER_CONTEXT_LIMITS.introduction + 1),
          resume: '',
          project: '',
          instructions: '',
        },
      ],
      [ANSWER_IPC.getKeys, { provider: 'openai' }],
      [ANSWER_IPC.addKey, { provider: 'gemini', label: 'a', key: 'short' }],
      [ANSWER_IPC.addKey, { provider: 'gemini', label: 'a', key: 'has spaces in the key!' }],
      [ANSWER_IPC.removeKey, { provider: 'gemini', id: '../x' }],
      [ANSWER_IPC.enableKey, { provider: 'gemini', id: 'key-00000001' }],
      [ANSWER_IPC.renameKey, { provider: 'gemini', id: 'key-00000001', label: '' }],
      [ANSWER_IPC.moveKey, { provider: 'gemini', id: 'key-00000001', direction: 'left' }],
      [ANSWER_IPC.recheckKeys, {}],
      [ANSWER_IPC.answerThis, { lineId: '' }],
      [ANSWER_IPC.getSettings, 'unexpected'],
    ];
    for (const [channel, payload] of bad) {
      await expect(call(channel, good, payload), channel).rejects.toThrow();
    }
  });

  it('refuses to turn answering on without confirmation', async () => {
    const settings = {
      enabled: true,
      mode: 'questions',
      includeShareAudio: true,
      providerOrder: ['groq', 'gemini'],
    };
    await expect(
      call(ANSWER_IPC.setSettings, good, { settings, confirmed: false }),
    ).rejects.toThrow(/confirmation/);
  });

  it('returns the saved context to a trusted sender', async () => {
    expect(await call(ANSWER_IPC.getContext, good)).toEqual({
      introduction: '',
      resume: '',
      project: '',
      instructions: '',
    });
    await expect(call(ANSWER_IPC.getContext, good, 'unexpected')).rejects.toThrow();
  });

  it('returns default settings and context counts to a trusted sender', async () => {
    expect(await call(ANSWER_IPC.getSettings, good)).toMatchObject({
      enabled: false,
      providerOrder: ['groq', 'gemini'],
    });
    expect(await call(ANSWER_IPC.getContextLengths, good)).toEqual({
      introduction: 0,
      resume: 0,
      project: 0,
      instructions: 0,
    });
  });
});
