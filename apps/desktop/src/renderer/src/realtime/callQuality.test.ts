// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CallQualityStore } from './callQuality';
import { resetVideoQualityPrefsForTests, setVideoQualityPrefs } from './videoQualityPrefs';
import type { RoomLike } from './types';

function setup(opts: { cameraOn?: boolean; sharing?: boolean; live?: 'live' | 'next' } = {}) {
  const room = {
    setCameraQuality: vi.fn(async () => undefined),
    setScreenQuality: vi.fn(async () => opts.live ?? 'live'),
    setViewerQuality: vi.fn(),
  };
  const runCameraRestart = vi.fn(async (run: () => Promise<void>) => {
    await run();
    return true;
  });
  const store = new CallQualityStore({
    room: () => room as unknown as RoomLike,
    connected: () => true,
    cameraOn: () => opts.cameraOn ?? false,
    sharing: () => opts.sharing ?? false,
    runCameraRestart,
  });
  return { room, store, runCameraRestart };
}

describe('CallQualityStore', () => {
  beforeEach(() => {
    localStorage.clear();
    resetVideoQualityPrefsForTests();
  });

  it('starts from the saved defaults on reset', () => {
    const { store } = setup();
    setVideoQualityPrefs({ camera: 'medium', screen: 'p720' });
    store.reset();
    expect(store.getSnapshot()).toMatchObject({ camera: 'medium', screen: 'p720', viewer: 'auto' });
  });

  it('restarts the camera live when it is on, otherwise only stores it', async () => {
    const on = setup({ cameraOn: true });
    await on.store.setCamera('high');
    expect(on.runCameraRestart).toHaveBeenCalledTimes(1);
    expect(on.room.setCameraQuality).toHaveBeenCalledWith('high', true);
    const off = setup({ cameraOn: false });
    await off.store.setCamera('low');
    expect(off.runCameraRestart).not.toHaveBeenCalled();
    expect(off.room.setCameraQuality).toHaveBeenCalledWith('low', false);
  });

  it('flags a running share that could not change live', async () => {
    const { store, room } = setup({ sharing: true, live: 'next' });
    await store.setScreen('p1080f60');
    expect(room.setScreenQuality).toHaveBeenCalledWith('p1080f60', true);
    expect(store.getSnapshot().screenNext).toBe(true);
    const ok = setup({ sharing: true, live: 'live' });
    await ok.store.setScreen('p720');
    expect(ok.store.getSnapshot().screenNext).toBe(false);
  });

  it('keeps tile choices and forwards requests to the room', () => {
    const { store, room } = setup();
    store.setTile('cam:a', 'low');
    expect(store.getSnapshot().tiles).toEqual({ 'cam:a': 'low' });
    store.setTile('cam:a', null);
    expect(store.getSnapshot().tiles).toEqual({});
    store.request('a', 'screen', 'medium');
    expect(room.setViewerQuality).toHaveBeenCalledWith('a', 'screen', 'medium');
  });
});
