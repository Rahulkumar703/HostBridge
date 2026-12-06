import { describe, expect, it } from 'vitest';
import {
  appConfigSchema,
  appInfoSchema,
  opacityPayloadSchema,
  windowControlSchema,
  windowStateSchema,
  captureSourceIdSchema,
  captureSourcesResultSchema,
  IPC,
} from './ipc';

describe('ipc contracts', () => {
  it('uses domain:action channel names', () => {
    for (const channel of Object.values(IPC)) {
      expect(channel).toMatch(/^[a-z]+:[a-zA-Z]+$/);
    }
  });

  it('only accepts an opacity that keeps the window visible', () => {
    for (const ok of [0.3, 0.55, 1]) expect(opacityPayloadSchema.safeParse(ok).success).toBe(true);
    for (const bad of [0, 0.29, 1.01, -1, NaN, '0.5', null]) {
      expect(opacityPayloadSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('only accepts the three window controls and a boolean state', () => {
    for (const ok of ['minimize', 'toggleMaximize', 'close']) {
      expect(windowControlSchema.safeParse(ok).success).toBe(true);
    }
    for (const bad of ['maximize', 'quit', '', 1, null, undefined]) {
      expect(windowControlSchema.safeParse(bad).success).toBe(false);
    }
    expect(windowStateSchema.safeParse({ maximized: true, captureHidden: false }).success).toBe(
      true,
    );
    expect(windowStateSchema.safeParse({ maximized: true }).success).toBe(false);
    expect(windowStateSchema.safeParse({ maximized: 'yes', captureHidden: true }).success).toBe(
      false,
    );
  });

  it('accepts a valid app info payload', () => {
    const result = appInfoSchema.safeParse({
      name: 'HostBridge',
      version: '0.0.0',
      platform: 'win32',
      contentProtection: true,
      opacity: 1,
      clickThrough: false,
    });
    expect(result.success).toBe(true);
  });

  it('accepts app config with an http(s) API and a ws(s) call server', () => {
    expect(
      appConfigSchema.safeParse({
        apiUrl: 'http://127.0.0.1:8787',
        livekitUrl: 'ws://127.0.0.1:7880',
      }).success,
    ).toBe(true);
    expect(
      appConfigSchema.safeParse({
        apiUrl: 'https://api.example.com',
        livekitUrl: 'wss://live.example.com',
      }).success,
    ).toBe(true);
  });

  it.each([
    ['no call server', { apiUrl: 'http://x' }],
    ['a non-http API', { apiUrl: 'ftp://x', livekitUrl: 'ws://y' }],
    ['a non-ws call server', { apiUrl: 'http://x', livekitUrl: 'http://y' }],
    ['nothing', null],
  ])('rejects app config with %s', (_name, value) => {
    expect(appConfigSchema.safeParse(value).success).toBe(false);
  });

  it('validates capture sources', () => {
    const ok = {
      id: 'screen:0:0',
      name: 'Screen 1',
      kind: 'screen',
      thumbnail: 'data:image/png;base64,AA',
    };
    expect(captureSourcesResultSchema.safeParse([ok]).success).toBe(true);
    expect(captureSourcesResultSchema.safeParse([{ ...ok, kind: 'tab' }]).success).toBe(false);
    expect(
      captureSourcesResultSchema.safeParse([{ ...ok, thumbnail: 'https://x/y.png' }]).success,
    ).toBe(false);
    expect(captureSourceIdSchema.safeParse('').success).toBe(false);
  });

  it('rejects an invalid app info payload', () => {
    expect(appInfoSchema.safeParse({ name: 'HostBridge' }).success).toBe(false);
    expect(appInfoSchema.safeParse(null).success).toBe(false);
  });
});
