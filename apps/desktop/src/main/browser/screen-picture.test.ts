import { describe, expect, it, vi } from 'vitest';

const electron = vi.hoisted(() => ({
  screen: {
    getCursorScreenPoint: () => ({ x: 0, y: 0 }),
    getDisplayNearestPoint: () => ({ id: 7, size: { width: 1920, height: 1080 }, scaleFactor: 1 }),
  },
  desktopCapturer: { getSources: vi.fn() },
}));
vi.mock('electron', () => electron);
import { pictureSize, takeScreenPicture } from './screen-picture';

const source = (id: string, text: string) => ({
  display_id: id,
  thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from(text) },
});

function setup(hidden: boolean) {
  const steps: string[] = [];
  const win = {
    isDestroyed: () => false,
    setContentProtection: (on: boolean) => steps.push(`hide ${String(on)}`),
  };
  const visibility = { get: () => hidden, reapply: () => steps.push('as before') };
  electron.desktopCapturer.getSources.mockImplementation(() => {
    steps.push('picture');
    return Promise.resolve([source('3', 'other'), source('7', 'mine')]);
  });
  return {
    steps,
    take: () =>
      takeScreenPicture(win as never, visibility as never, (on) =>
        steps.push(`pop-ups ${String(on)}`),
      ),
  };
}

describe('screen picture', () => {
  it('takes the screen the mouse is on and leaves HostBridge out only for that moment', async () => {
    const t = setup(false);
    expect(Buffer.from((await t.take()) ?? '', 'base64').toString()).toBe('mine');
    expect(t.steps).toEqual(['hide true', 'pop-ups true', 'picture', 'as before', 'pop-ups false']);
  });

  it('puts the window back when the picture fails', async () => {
    const t = setup(false);
    electron.desktopCapturer.getSources.mockRejectedValue(new Error('no'));
    await expect(t.take()).rejects.toThrow('no');
    expect(t.steps.slice(-2)).toEqual(['as before', 'pop-ups false']);
  });

  it('is at most 2048 real pixels on its longer side', () => {
    expect(pictureSize({ size: { width: 1920, height: 1080 }, scaleFactor: 1 })).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(pictureSize({ size: { width: 1920, height: 1080 }, scaleFactor: 2 })).toEqual({
      width: 2048,
      height: 1152,
    });
  });
});
