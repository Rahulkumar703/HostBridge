// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CaptionDrag } from '@hostbridge/shared';
import { useCaptionRows, type CaptionsSource } from '../hooks/useCaptionRows';
import type { SubtitleLine } from '../subtitles/types';
import { CaptionRows } from './CaptionRows';
import { Captions } from './Captions';

const line = (id: number, who: string, text: string, final = true): SubtitleLine => ({
  id,
  sourceId: `mic:${who}`,
  text,
  final,
  color: 0,
});

function Harness(source: CaptionsSource) {
  const { rows, announce } = useCaptionRows(source);
  return (
    <>
      <p data-testid="announce">{announce}</p>
      <CaptionRows rows={rows} compact={false} />
    </>
  );
}
const source = (lines: SubtitleLine[], extra: Partial<CaptionsSource> = {}): CaptionsSource => ({
  lines,
  status: { state: 'on' },
  nameOf: (id) => id.slice(4),
  ...extra,
});
const texts = () => screen.queryAllByTestId('caption-row').map((row) => row.textContent);

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('what the captions show', () => {
  it('says once that subtitles are getting ready or downloading', () => {
    const view = render(
      <Harness {...source([], { status: { state: 'downloading', percent: 40 } })} />,
    );
    expect(screen.getByText('Downloading speech model… 40%')).toBeTruthy();
    expect(screen.getByText('Downloading speech model')).toBeTruthy();
    view.rerender(<Harness {...source([], { status: { state: 'on' } })} />);
    expect(screen.queryByText(/Downloading/)).toBeNull();
  });

  it('has a button for a window of its own only where it can move', () => {
    const rows = [{ name: '', tone: 0, text: 'hello' }];
    const onDetach = vi.fn();
    const props = { rows, compact: false, position: null, onMove: vi.fn() };
    const view = render(<Captions {...props} onDetach={onDetach} />);
    const button = screen.getByRole('button', { name: 'Captions in their own window' });
    fireEvent.click(button);
    expect(onDetach).toHaveBeenCalledTimes(1);
    view.rerender(<Captions {...props} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows only icons while the words are on their way, next to what was said', () => {
    const view = render(<Harness {...source([line(1, 'Sam', 'hello')], { listening: ['mic'] })} />);
    const icons = screen.getByRole('img', { name: 'Listening' });
    expect(icons.textContent).toBe('');
    expect(texts()).toEqual(['hello']);
    view.rerender(<Harness {...source([line(1, 'Sam', 'hello')])} />);
    expect(screen.queryByRole('img', { name: 'Listening' })).toBeNull();
  });

  it('names nobody while one person speaks', () => {
    render(<Harness {...source([line(1, 'Sam', 'hello'), line(2, 'Sam', 'there')])} />);
    expect(texts()).toEqual(['hello there']);
  });

  it('keeps the last two turns with names, and announces only finished lines', () => {
    const lines = [line(1, 'Sam', 'one'), line(2, 'Ana', 'two'), line(3, 'Sam', 'three', false)];
    render(<Harness {...source(lines)} />);
    expect(texts()).toEqual(['Anatwo', 'Samthree']);
    expect(screen.getByTestId('announce').textContent).toBe('Ana: two');
  });

  it('goes about six seconds after the last change, and only new text comes back', () => {
    vi.useFakeTimers();
    const first = line(1, 'Sam', 'old words');
    const view = render(<Harness {...source([first])} />);
    act(() => void vi.advanceTimersByTime(5900));
    expect(texts()).toEqual(['old words']);
    act(() => void vi.advanceTimersByTime(200));
    expect(texts()).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
    view.rerender(<Harness {...source([first, line(2, 'Sam', 'new words')])} />);
    expect(texts()).toEqual(['new words']);
  });

  it('keeps "getting ready" for as long as it lasts', () => {
    vi.useFakeTimers();
    render(<Harness {...source([], { status: { state: 'loading' } })} />);
    act(() => void vi.advanceTimersByTime(20_000));
    expect(texts()).toEqual(['Getting captions ready…']);
  });

  it('uses no classes that depend on the window size', () => {
    const view = render(<CaptionRows compact rows={[{ name: 'Sam', tone: 1, text: 'hi' }]} />);
    expect(view.container.innerHTML).not.toMatch(/short:|max-\[|\dv[wh]/);
  });
});

describe('placing and mirroring the captions', () => {
  let frames: Array<() => void> = [];
  const flush = () =>
    act(() => {
      for (const run of frames.splice(0)) run();
    });
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
    vi.stubGlobal('cancelAnimationFrame', () => undefined);
    // The area is 500 high at y 100; the captions block is 100 high at its bottom.
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: Element,
    ) {
      const area = this.className.includes('inset-0');
      return (
        area
          ? { left: 0, top: 100, width: 600, height: 500 }
          : { left: 150.4, top: 500, width: 299.2, height: 100 }
      ) as DOMRect;
    });
  });

  const rows = [{ name: '', tone: 0, text: 'hi' }];
  const place = () => screen.getByTestId('captions').parentElement!;
  function setup(extra: Partial<ComponentProps<typeof Captions>> = {}) {
    const onMove = vi.fn();
    const props = { rows, compact: false, position: null, onMove, ...extra };
    return { onMove, view: render(<Captions {...props} />) };
  }

  it('sits near the bottom by default, higher over ChatGPT, and where it was saved', () => {
    const { view, onMove } = setup();
    expect(place().style.top).toBe('calc(100% - 4px)');
    view.rerender(<Captions rows={rows} compact={false} position={null} onMove={onMove} raised />);
    expect(place().style.top).toBe('calc(100% - 98px)');
    view.rerender(<Captions rows={rows} compact={false} position={0.75} onMove={onMove} raised />);
    expect(place().style.top).toBe('25%');
  });

  it('is dragged with the mouse and saved once when the drag ends', () => {
    const { onMove } = setup({ position: 0 });
    const block = screen.getByRole('group', { name: 'Captions' });
    fireEvent(block, new MouseEvent('pointerdown', { bubbles: true, clientY: 500 }));
    fireEvent(block, new MouseEvent('pointermove', { bubbles: true, clientY: 400 }));
    expect(onMove).not.toHaveBeenCalled();
    fireEvent(block, new MouseEvent('pointerup', { bubbles: true }));
    expect(onMove.mock.calls).toEqual([[0.25]]);
  });

  it('tells main the rectangle and rows only on change, follows its drags, and ends with null', () => {
    let drag: (value: CaptionDrag) => void = () => undefined;
    const setCaptions = vi.fn();
    const { view, onMove } = setup({
      mirror: true,
      setCaptions,
      onCaptionDrag: (listener) => {
        drag = listener;
        return () => undefined;
      },
    });
    flush();
    expect(setCaptions.mock.calls).toEqual([
      [{ rect: { x: 150, y: 500, width: 300, height: 100 }, compact: false, rows }],
    ]);
    fireEvent(window, new Event('resize'));
    flush();
    expect(setCaptions).toHaveBeenCalledTimes(1);
    act(() => drag({ dy: -200, done: false }));
    act(() => drag({ dy: 0, done: true }));
    expect(onMove.mock.calls).toEqual([[0.5]]);
    view.unmount();
    expect(setCaptions).toHaveBeenLastCalledWith(null);
  });

  it('sends nothing while the website is not showing', () => {
    const setCaptions = vi.fn();
    setup({ mirror: false, setCaptions });
    flush();
    expect(setCaptions).not.toHaveBeenCalled();
  });
});
