// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AttachableTrack, ParticipantView } from '../realtime/types';
import { ShareTile, VideoTile } from './VideoTile';

const track = () => ({ attach: vi.fn(), detach: vi.fn() }) as unknown as AttachableTrack;
const person = (extra: Partial<ParticipantView> = {}): ParticipantView => ({
  id: 'Sam',
  name: 'Sam',
  isLocal: false,
  videoTrack: track(),
  audioTrack: null,
  shareAvailable: true,
  shareTrack: track(),
  shareAudioTrack: null,
  ...extra,
});

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
    left: 0,
    top: 0,
    width: 400,
    height: 200,
  } as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const layer = () => document.querySelector('video')!.parentElement!;
const wheel = (init: WheelEventInit) => {
  const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, ...init });
  act(() => void screen.getByRole('figure').dispatchEvent(event));
  return event;
};
/** As far as it goes; one wheel event only zooms a little. */
const pinchIn = () => {
  for (let i = 0; i < 10; i += 1) {
    wheel({ ctrlKey: true, deltaY: -1000, clientX: 200, clientY: 100 });
  }
};
const pointer = (target: EventTarget, type: string, clientX: number, clientY: number) =>
  act(() => void target.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX, clientY })));
const resetButton = () => screen.queryByRole('button', { name: /^Reset zoom/ });

describe('pinch zoom on a video tile', () => {
  it('zooms around the pointer up to 5 times, pans within the picture, and resets', () => {
    render(<ShareTile participant={person()} onUnwatch={vi.fn()} />);
    expect(wheel({ deltaY: 100 }).defaultPrevented).toBe(false); // not zoomed: left alone
    const pinch = wheel({ ctrlKey: true, deltaY: -1000, clientX: 200, clientY: 100 });
    expect(pinch.defaultPrevented).toBe(true);
    expect(resetButton()!.textContent).toBe('Reset zoom 128%'); // one event, one small step
    pinchIn();
    expect(layer().style.transform).toBe('translate(-800px, -400px) scale(5)');
    expect(resetButton()!.textContent).toBe('Reset zoom 500%');
    wheel({ deltaX: -9999, deltaY: -9999 });
    expect(layer().style.transform).toBe('translate(0px) scale(5)');
    fireEvent.click(resetButton()!);
    expect(layer().style.transform).toBe('');
    expect(resetButton()).toBeNull();
  });

  it('a drag pans without clicking the watch overlay; double-click resets', () => {
    const toggle = vi.fn();
    render(<VideoTile participant={person()} canShare onToggleShare={toggle} />);
    pinchIn();
    const overlay = screen.getByRole('button', { name: "Hide Sam's screen" });
    pointer(overlay, 'pointerdown', 100, 100);
    pointer(window, 'pointermove', 150, 120);
    pointer(window, 'pointerup', 150, 120);
    fireEvent.click(overlay);
    expect(toggle).not.toHaveBeenCalled();
    expect(layer().style.transform).toBe('translate(-750px, -380px) scale(5)');
    fireEvent.click(overlay);
    expect(toggle).toHaveBeenCalledTimes(1);
    fireEvent.doubleClick(overlay);
    expect(layer().style.transform).toBe('');
  });

  it('resets when the track changes, and small tiles do not zoom', () => {
    const view = render(<VideoTile participant={person()} />);
    wheel({ ctrlKey: true, deltaY: -50 });
    expect(resetButton()).toBeTruthy();
    view.rerender(<VideoTile participant={person({ videoTrack: track() })} />);
    expect(resetButton()).toBeNull();
    view.rerender(<VideoTile participant={person()} compact />);
    expect(wheel({ ctrlKey: true, deltaY: -50 }).defaultPrevented).toBe(false);
  });
});
