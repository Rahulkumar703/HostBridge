import { describe, expect, it, vi } from 'vitest';
import { ANSWER_IPC, HISTORY_IPC, IPC } from '@hostbridge/shared';

const h = vi.hoisted(() => ({
  invoked: [] as string[],
  exposed: [] as [string, Record<string, (...a: unknown[]) => unknown>][],
  listened: [] as string[],
  removed: [] as string[],
  reply: undefined as unknown,
}));

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (k: string, v: Record<string, (...a: unknown[]) => unknown>) =>
      h.exposed.push([k, v]),
  },
  ipcRenderer: {
    invoke: (c: string) => {
      h.invoked.push(c);
      return Promise.resolve(h.reply);
    },
    postMessage: (c: string) => {
      h.invoked.push(c);
    },
    on: (c: string) => h.listened.push(c),
    removeListener: (c: string) => h.removed.push(c),
  },
}));

await import('./index');

const api = h.exposed[0]?.[1] ?? {};

describe('preload bridge', () => {
  it('exposes exactly one object, named hostbridge', () => {
    expect(h.exposed).toHaveLength(1);
    expect(h.exposed[0]?.[0]).toBe('hostbridge');
  });

  it('exposes only functions and never ipcRenderer, send or invoke', () => {
    for (const [name, value] of Object.entries(api)) {
      if (name === 'subtitles' || name === 'updates' || name === 'answers' || name === 'history') {
        for (const [inner, fn] of Object.entries(value as object)) {
          expect(typeof fn, `${name}.${inner}`).toBe('function');
        }
      } else {
        expect(typeof value, name).toBe('function');
      }
    }
    for (const bad of ['ipcRenderer', 'send', 'invoke', 'on', 'removeListener']) {
      expect(api).not.toHaveProperty(bad);
    }
  });

  it('uses exactly the channels in IPC, no extras and none missing', async () => {
    const args: Record<string, unknown[]> = {
      log: [{ level: 'info', scope: 's', message: 'm' }],
      setContentProtection: [true],
      controlWindow: ['minimize'],
      setClickThrough: [true],
      setAlwaysOnTop: [true],
      setOpacity: [0.9],
      login: ['o@example.com', 'a-password'],
      register: ['o@example.com', 'a-long-password', 'Olly'],
      copyText: ['ABC'],
      openExternalLink: ['get-groq-key'],
      copySubtitleText: ['hello'],
      setShortcut: ['toggleClickThrough', null],
      setKeyEnabled: ['toggleCaptureVisibility', true],
      setEnvironmentSelection: [{ serverId: 'builtin' }],
      checkServerAddress: ['100.64.0.5'],
      setAlertPrefs: [{ popup: false, notifications: false, hiddenCheck: false }],
      checkServer: ['builtin'],
      addServer: ['100.64.0.5', false],
      removeServer: ['srv-0a1b2c3d'],
      selectCaptureSource: ['screen:1:0'],
      armComputerSound: [],
      'subtitles.selectModel': ['parakeet-110m'],
      'subtitles.downloadModel': ['parakeet-110m'],
      'subtitles.removeModel': ['parakeet-110m'],
      'subtitles.setEngine': ['local', false],
      'subtitles.addKey': ['Account 1', 'k'.repeat(32)],
      'subtitles.renameKey': ['abcdefgh-1234', 'New name'],
      'subtitles.removeKey': ['abcdefgh-1234'],
      'subtitles.moveKey': ['abcdefgh-1234', 'up'],
      'answers.setSettings': [
        {
          enabled: false,
          mode: 'questions',
          includeShareAudio: true,
          autoAnswer: false,
          rotateKeys: { gemini: true, groq: true, subtitles: true },
          providerOrder: ['gemini'],
        },
        false,
      ],
      'answers.setContext': [{ resume: 'text' }],
      'answers.getKeys': ['gemini'],
      'answers.addKey': [{ provider: 'gemini', label: 'One', key: 'k'.repeat(32) }],
      'answers.removeKey': [{ provider: 'gemini', id: 'abcdefgh-1234' }],
      'answers.enableKey': [{ provider: 'gemini', id: 'abcdefgh-1234', enabled: true }],
      'answers.renameKey': [{ provider: 'gemini', id: 'abcdefgh-1234', label: 'New' }],
      'answers.moveKey': [{ provider: 'gemini', id: 'abcdefgh-1234', direction: 'up' }],
      'answers.recheckKeys': ['gemini'],
      'answers.answerThis': ['mic:a:1'],
      'history.append': [
        {
          code: 'ABCDEFGHJK',
          session: 's1',
          entries: [{ t: 1, kind: 'line', who: 'A', src: 'mic', text: 'hi' }],
        },
      ],
      'history.get': ['ABCDEFGHJK'],
      'history.sessions': ['ABCDEFGHJK'],
      'history.summary': ['ABCDEFGHJK'],
      'history.copy': ['ABCDEFGHJK'],
      'history.exportTxt': ['ABCDEFGHJK'],
      'history.delete': ['ABCDEFGHJK', 's1'],
      'history.prune': [['ABCDEFGHJK']],
      'history.setSubtitlePrefs': [
        {
          autoCopyLines: false,
          scrollToLatest: false,
          subtitleOthers: true,
          subtitleMyVoice: false,
          subtitleMySound: false,
          saveHistory: false,
          historyNoticeAccepted: false,
        },
      ],
    };
    const subscribers = [
      'onWindowState',
      'onClickThroughChange',
      'onOpacityChange',
      'onJoinLink',
      'onWindowVisibility',
      'subtitles.onStatus',
      'subtitles.onText',
      'subtitles.onListening',
      'subtitles.onModelInfo',
      'subtitles.onCloudState',
      'updates.onStatus',
      'answers.onEvent',
    ];
    const flat: [string, (...a: unknown[]) => unknown][] = [];
    for (const [name, value] of Object.entries(api)) {
      if (name === 'subtitles' || name === 'updates' || name === 'answers' || name === 'history') {
        for (const [inner, fn] of Object.entries(value as object)) {
          flat.push([`${name}.${inner}`, fn as (...a: unknown[]) => unknown]);
        }
      } else flat.push([name, value as (...a: unknown[]) => unknown]);
    }
    for (const [name, fn] of flat) {
      if (subscribers.includes(name)) {
        const off = fn(() => undefined) as () => void;
        off();
      } else {
        // The answer is not valid; only the channel used matters here.
        await Promise.resolve(fn(...(args[name] ?? []))).catch(() => undefined);
      }
    }
    expect(new Set([...h.invoked, ...h.listened])).toEqual(
      new Set([...Object.values(IPC), ...Object.values(ANSWER_IPC), ...Object.values(HISTORY_IPC)]),
    );
    expect(h.removed.sort()).toEqual([...h.listened].sort());
  });

  it('rejects a bad history payload before it is sent', async () => {
    h.invoked.length = 0;
    await expect(
      api['history'] &&
        (api['history'] as never as { get(c: string): Promise<unknown> }).get('bad'),
    ).rejects.toThrow();
    expect(h.invoked).toEqual([]);
  });

  it('passes the optional session through and refuses a bad one', async () => {
    const hist = api['history'] as never as {
      get(c: string, s?: string): Promise<unknown>;
      sessions(c: string): Promise<unknown>;
    };
    h.invoked.length = 0;
    await Promise.resolve(hist.get('ABCDEFGHJK', 's1')).catch(() => undefined);
    await Promise.resolve(hist.sessions('ABCDEFGHJK')).catch(() => undefined);
    expect(h.invoked).toContain(HISTORY_IPC.get);
    expect(h.invoked).toContain(HISTORY_IPC.sessions);
    h.invoked.length = 0;
    await expect(hist.get('ABCDEFGHJK', '')).rejects.toThrow();
    await expect(hist.sessions('bad')).rejects.toThrow();
    expect(h.invoked).toEqual([]);
  });

  it('parses environment answers and refuses a bad one', async () => {
    const good = {
      builtin: { env: 'dev', apiUrl: 'http://127.0.0.1:8787', livekitUrl: 'ws://127.0.0.1:7880' },
      servers: [{ id: 'srv-0a1b2c3d', address: '100.64.0.5' }],
      customAllowed: true,
      selection: { serverId: 'builtin' },
      active: { serverId: 'builtin' },
    };
    h.reply = good;
    await expect(api['getEnvironmentState']?.()).resolves.toEqual(good);
    h.reply = { ...good, builtin: { ...good.builtin, apiUrl: 'ftp://x' } };
    await expect(api['getEnvironmentState']?.()).rejects.toThrow();
    h.reply = { restartRequired: false };
    await expect(api['setEnvironmentSelection']?.({ serverId: 'builtin' })).rejects.toThrow();
    h.reply = { restartRequired: true };
    await expect(api['setEnvironmentSelection']?.({ serverId: 'builtin' })).resolves.toEqual({
      restartRequired: true,
    });
    h.reply = undefined;
  });

  it('checks, adds and removes servers, refusing bad input and answers before sending', async () => {
    h.reply = { reachable: true };
    await expect(api['checkServerAddress']?.('100.64.0.5')).resolves.toEqual({ reachable: true });
    await expect(api['checkServer']?.('builtin')).resolves.toEqual({ reachable: true });
    h.reply = { reachable: 'yes' };
    await expect(api['checkServerAddress']?.('100.64.0.5')).rejects.toThrow();
    const list = {
      servers: [{ id: 'srv-0a1b2c3d', address: '100.64.0.5:8787' }],
      selection: { serverId: 'builtin' },
    };
    h.reply = list;
    await expect(api['addServer']?.('100.64.0.5:8787', false)).resolves.toEqual(list);
    await expect(api['removeServer']?.('srv-0a1b2c3d')).resolves.toEqual(list);
    h.reply = { servers: 'none' };
    await expect(api['removeServer']?.('srv-0a1b2c3d')).rejects.toThrow();
    h.reply = undefined;
    const before = h.invoked.length;
    for (const bad of ['http://x', 'a b', 'user:pw@host', '', 5]) {
      await expect(api['checkServerAddress']?.(bad)).rejects.toThrow();
      await expect(api['addServer']?.(bad, true)).rejects.toThrow();
    }
    for (const bad of ['http://evil.example', 'A B', '', 5]) {
      await expect(api['checkServer']?.(bad)).rejects.toThrow();
      await expect(api['removeServer']?.(bad)).rejects.toThrow();
    }
    await expect(api['addServer']?.('100.64.0.5', 'yes')).rejects.toThrow();
    expect(h.invoked.length).toBe(before);
  });

  it('lets an answer-sized text (1,500 characters, with a newline) be copied, which the room-code copy rejects', async () => {
    const answer = `${'a'.repeat(750)}
${'b'.repeat(749)}`;
    await expect(api['copySubtitleText']?.(answer)).resolves.toBeUndefined();
    await expect(api['copyText']?.(answer)).rejects.toThrow();
  });

  it('rejects bad arguments before anything is sent', async () => {
    const before = h.invoked.length;
    await expect(api['setOpacity']?.('x')).rejects.toThrow();
    await expect(api['controlWindow']?.('explode')).rejects.toThrow();
    await expect(api['copyText']?.('')).rejects.toThrow();
    await expect(api['openExternalLink']?.('https://evil.example')).rejects.toThrow();
    await expect(api['copyText']?.('a'.repeat(65))).rejects.toThrow();
    await expect(api['copySubtitleText']?.('a'.repeat(4001))).rejects.toThrow();
    await expect(api['setKeyEnabled']?.('nope', true)).rejects.toThrow();
    await expect(api['setKeyEnabled']?.('toggleWindow', 'yes')).rejects.toThrow();
    await expect(api['setEnvironmentSelection']?.({})).rejects.toThrow();
    await expect(
      api['setEnvironmentSelection']?.({ serverId: 'http://evil.example' }),
    ).rejects.toThrow();
    await expect(api['login']?.('not-an-email', 'x')).rejects.toThrow();
    await expect(api['register']?.('o@example.com', 'short', 'Olly')).rejects.toThrow();
    const sub = api['subtitles'] as unknown as Record<string, (id: unknown) => Promise<void>>;
    for (const name of ['selectModel', 'downloadModel', 'removeModel']) {
      await expect(sub[name]?.('../../evil')).rejects.toThrow();
    }
    expect(h.invoked.length).toBe(before);
  });
});
