import { describe, expect, it, vi } from 'vitest';
import { IPC } from '@hostbridge/shared';

const h = vi.hoisted(() => ({
  exposed: [] as [string, Record<string, (...a: unknown[]) => unknown>][],
  invoked: [] as string[],
  listened: [] as string[],
  removed: [] as string[],
}));

vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (k: string, v: Record<string, (...a: unknown[]) => unknown>) =>
      h.exposed.push([k, v]),
  },
  ipcRenderer: {
    invoke: (c: string) => {
      h.invoked.push(c);
      return Promise.resolve(undefined);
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
      if (name === 'subtitles' || name === 'updates') {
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
      copySubtitleText: ['hello'],
      setShortcut: ['toggleClickThrough', null],
      setKeyEnabled: ['toggleCaptureVisibility', true],
      selectCaptureSource: ['screen:1:0'],
      'subtitles.selectModel': ['parakeet-110m'],
      'subtitles.downloadModel': ['parakeet-110m'],
      'subtitles.removeModel': ['parakeet-110m'],
      'subtitles.setTerms': [['Kafka']],
      'subtitles.setEngine': ['local', false],
      'subtitles.addKey': ['Account 1', 'k'.repeat(32)],
      'subtitles.renameKey': ['abcdefgh-1234', 'New name'],
      'subtitles.removeKey': ['abcdefgh-1234'],
      'subtitles.moveKey': ['abcdefgh-1234', 'up'],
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
    ];
    const flat: [string, (...a: unknown[]) => unknown][] = [];
    for (const [name, value] of Object.entries(api)) {
      if (name === 'subtitles' || name === 'updates') {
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
    expect(new Set([...h.invoked, ...h.listened])).toEqual(new Set(Object.values(IPC)));
    expect(h.removed.sort()).toEqual([...h.listened].sort());
  });

  it('rejects bad arguments before anything is sent', async () => {
    const before = h.invoked.length;
    await expect(api['setOpacity']?.('x')).rejects.toThrow();
    await expect(api['controlWindow']?.('explode')).rejects.toThrow();
    await expect(api['copyText']?.('')).rejects.toThrow();
    await expect(api['copyText']?.('a'.repeat(65))).rejects.toThrow();
    await expect(api['copySubtitleText']?.('a'.repeat(4001))).rejects.toThrow();
    await expect(api['setKeyEnabled']?.('nope', true)).rejects.toThrow();
    await expect(api['setKeyEnabled']?.('toggleWindow', 'yes')).rejects.toThrow();
    await expect(api['login']?.('not-an-email', 'x')).rejects.toThrow();
    await expect(api['register']?.('o@example.com', 'short', 'Olly')).rejects.toThrow();
    const sub = api['subtitles'] as unknown as Record<string, (id: unknown) => Promise<void>>;
    for (const name of ['selectModel', 'downloadModel', 'removeModel']) {
      await expect(sub[name]?.('../../evil')).rejects.toThrow();
    }
    const terms = sub['setTerms'] as unknown as (t: unknown) => Promise<void>;
    await expect(terms(Array(201).fill('a'))).rejects.toThrow();
    await expect(terms(['x'.repeat(61)])).rejects.toThrow();
    await expect(terms('Kafka')).rejects.toThrow();
    expect(h.invoked.length).toBe(before);
  });
});
