import { describe, expect, it, vi } from 'vitest';
import type { UpdateStatus } from '@hostbridge/shared';
import { createUpdater, type UpdateDriver } from './updater';
import type { Logger } from './logger';

const log = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  write: vi.fn(),
  flushSync: vi.fn(),
  flush: vi.fn(),
  file: 'x',
} as unknown as Logger;

type Handler = (arg?: never) => void;
function fakeDriver(over: Partial<UpdateDriver> = {}) {
  const handlers = new Map<string, Handler>();
  const driver = {
    checkForUpdates: vi.fn(async () => undefined),
    downloadUpdate: vi.fn(async () => undefined),
    quitAndInstall: vi.fn(),
    on: vi.fn((event: string, fn: Handler) => {
      handlers.set(event, fn);
    }),
    ...over,
  } as unknown as UpdateDriver;
  const emit = (event: string, arg?: unknown): void => handlers.get(event)?.(arg as never);
  return { driver, emit };
}

function make(over: Partial<UpdateDriver> = {}) {
  const f = fakeDriver(over);
  const seen: UpdateStatus[] = [];
  const updater = createUpdater({
    driver: f.driver,
    log,
    onStatus: (s) => seen.push(s),
    now: () => 1000,
  });
  return { ...f, updater, seen };
}

describe('createUpdater', () => {
  it('is disabled without a driver and does nothing', async () => {
    const updater = createUpdater({ driver: null, log, onStatus: vi.fn() });
    expect(updater.status()).toEqual({ state: 'disabled' });
    expect(await updater.check()).toEqual({ state: 'disabled' });
    expect(await updater.download()).toEqual({ state: 'disabled' });
    expect(() => updater.install()).not.toThrow();
  });

  it('reports a newer version and waits for the user', async () => {
    const t = make({
      checkForUpdates: vi.fn(async () => {
        t.emit('update-available', { version: '0.4.0' });
      }),
    });
    expect(await t.updater.check()).toEqual({ state: 'available', version: '0.4.0' });
    expect(t.driver.downloadUpdate).not.toHaveBeenCalled(); // never downloads on its own
  });

  it('reports up to date', async () => {
    const t = make({
      checkForUpdates: vi.fn(async () => {
        t.emit('update-not-available');
      }),
    });
    expect(await t.updater.check()).toEqual({ state: 'up_to_date', checkedAt: 1000 });
  });

  it('does not stay on checking when the driver says nothing', async () => {
    const t = make();
    expect((await t.updater.check()).state).toBe('up_to_date');
  });

  it('turns a failed check into a plain error and never throws', async () => {
    const t = make({
      checkForUpdates: vi.fn(async () => {
        throw new Error('getaddrinfo ENOTFOUND github.com');
      }),
    });
    const status = await t.updater.check();
    expect(status).toEqual({
      state: 'error',
      message: 'Could not reach the update server. Check the internet connection.',
    });
  });

  it('downloads only after a version was found, with progress', async () => {
    const t = make({
      checkForUpdates: vi.fn(async () => t.emit('update-available', { version: '0.4.0' })),
      downloadUpdate: vi.fn(async () => {
        t.emit('download-progress', { percent: 42.4 });
        t.emit('update-downloaded', { version: '0.4.0' });
      }),
    });
    expect((await t.updater.download()).state).toBe('idle'); // nothing found yet
    expect(t.driver.downloadUpdate).not.toHaveBeenCalled();
    await t.updater.check();
    const status = await t.updater.download();
    expect(status).toEqual({ state: 'downloaded', version: '0.4.0' });
    expect(t.seen).toContainEqual({ state: 'downloading', version: '0.4.0', percent: 42 });
  });

  it('shows a download failure and lets the user try again', async () => {
    let fail = true;
    const t = make({
      checkForUpdates: vi.fn(async () => t.emit('update-available', { version: '0.4.0' })),
      downloadUpdate: vi.fn(async () => {
        if (fail) throw new Error('sha512 checksum mismatch');
      }),
    });
    await t.updater.check();
    expect((await t.updater.download()).state).toBe('error');
    fail = false;
    await t.updater.check(); // the user checks again
    expect((await t.updater.download()).state).toBe('downloaded');
  });

  it('installs only when a version is downloaded', async () => {
    const t = make({
      checkForUpdates: vi.fn(async () => t.emit('update-available', { version: '0.4.0' })),
    });
    t.updater.install();
    expect(t.driver.quitAndInstall).not.toHaveBeenCalled();
    await t.updater.check();
    t.updater.install();
    expect(t.driver.quitAndInstall).not.toHaveBeenCalled(); // found, not downloaded
    await t.updater.download();
    t.updater.install();
    expect(t.driver.quitAndInstall).toHaveBeenCalledWith(false, true);
  });

  it('does not check again while checking or after the download finished', async () => {
    const t = make({
      checkForUpdates: vi.fn(async () => t.emit('update-available', { version: '0.4.0' })),
    });
    await t.updater.check();
    await t.updater.download();
    await t.updater.check();
    expect(t.driver.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it('schedules a first check after a delay and a repeat, and stops', () => {
    const calls: number[] = [];
    const cleared: unknown[] = [];
    const f = fakeDriver();
    const updater = createUpdater({
      driver: f.driver,
      log,
      onStatus: vi.fn(),
      setTimer: (_fn, ms) => {
        calls.push(ms);
        return {};
      },
      clearTimer: (t) => cleared.push(t),
    });
    updater.start();
    updater.start(); // second call changes nothing
    expect(calls).toEqual([30_000, 6 * 60 * 60 * 1000]);
    updater.stop();
    expect(cleared).toHaveLength(2);
  });
});
