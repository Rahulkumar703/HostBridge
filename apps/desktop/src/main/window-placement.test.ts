import { describe, expect, it } from 'vitest';
import {
  CORNER_MARGIN,
  NUDGE_STEP,
  keepInside,
  nextCorner,
  nextSize,
  nudge,
  placeExactly,
  REACHABLE,
  type Rect,
} from './window-placement';

const area: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
const win = (x: number, y: number, width = 640, height = 420): Rect => ({ x, y, width, height });

describe('window placement', () => {
  it('goes around the corners clockwise with a margin', () => {
    const topRight = nextCorner(win(100, 100), area); // starts top-left
    expect(topRight).toEqual(win(1920 - 640 - CORNER_MARGIN, CORNER_MARGIN)); // -> top-right
    const bottomRight = nextCorner(topRight, area);
    expect(bottomRight).toEqual(win(1920 - 640 - CORNER_MARGIN, 1040 - 420 - CORNER_MARGIN));
    const bottomLeft = nextCorner(bottomRight, area);
    expect(bottomLeft).toEqual(win(CORNER_MARGIN, 1040 - 420 - CORNER_MARGIN));
    expect(nextCorner(bottomLeft, area)).toEqual(win(CORNER_MARGIN, CORNER_MARGIN));
  });

  it('works on a second monitor with an offset work area', () => {
    const second: Rect = { x: 1920, y: 0, width: 1280, height: 720 };
    const moved = nextCorner(win(1920 + 10, 10), second);
    expect(moved.x).toBe(1920 + 1280 - 640 - CORNER_MARGIN);
    expect(moved.y).toBe(CORNER_MARGIN);
  });

  it('nudges past the edges without resizing, and leaves a strip to find it by', () => {
    expect(nudge(win(100, 100), area, 1, 0)).toEqual(win(100 + NUDGE_STEP, 100));
    expect(nudge(win(100, 100), area, 0, -1)).toEqual(win(100, 100 - NUDGE_STEP));
    expect(nudge(win(10, 10), area, -1, -1)).toEqual(win(-30, -30));
    expect(nudge(win(1280, 620), area, 1, 1)).toEqual(win(1320, 660));
    // Bigger than the screen: still only moved.
    expect(nudge(win(0, 0, 3000, 2000), area, 1, 0)).toEqual(win(40, 0, 3000, 2000));
    let far = win(100, 100);
    for (let i = 0; i < 100; i += 1) far = nudge(far, area, -1, -1);
    expect(far).toEqual(win(REACHABLE - 640, REACHABLE - 420));
    for (let i = 0; i < 100; i += 1) far = nudge(far, area, 1, 1);
    expect(far).toEqual(win(1920 - REACHABLE, 1040 - REACHABLE));
  });

  it('does not grow while it is moved on a scaled screen', () => {
    let bounds = win(100, 100, 962, 677);
    // What Windows does at 125%: the size asked for comes back a little bigger.
    const scaled = {
      getBounds: () => bounds,
      setBounds: (b: Rect) => {
        bounds = { ...b, width: b.width + 2, height: b.height + 1 };
      },
    };
    for (let i = 0; i < 20; i += 1) placeExactly(scaled, nudge(bounds, area, 1, 0));
    expect(bounds).toEqual(win(900, 100, 962, 677));
  });

  it('cycles the preset sizes and wraps to the smallest', () => {
    const medium = nextSize(win(100, 100), area);
    expect([medium.width, medium.height]).toEqual([960, 640]);
    const large = nextSize(medium, area);
    expect([large.width, large.height]).toEqual([1280, 800]);
    const wrapped = nextSize(large, area);
    expect([wrapped.width, wrapped.height]).toEqual([640, 420]);
  });

  it('keeps a resized window on screen and skips presets bigger than the screen', () => {
    const grown = nextSize(win(1500, 800, 960, 640), area); // would overflow at 1280x800
    expect(grown.x + grown.width).toBeLessThanOrEqual(1920);
    expect(grown.y + grown.height).toBeLessThanOrEqual(1040);
    const small: Rect = { x: 0, y: 0, width: 1000, height: 700 };
    expect(nextSize(win(0, 0, 960, 640), small).width).toBe(640); // 1280 does not fit: wrap
  });

  it('keepInside shrinks a window that is bigger than the area', () => {
    expect(keepInside(win(-50, -50, 3000, 2000), area)).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1040,
    });
  });
});
