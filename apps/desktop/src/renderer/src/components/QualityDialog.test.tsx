// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CallQuality, QualitySnapshot } from '../realtime/callQuality';
import { QualityDialog } from './QualityDialog';
import { QualityContext, StatsChip, TileQualityMenu, useTileQuality } from './tileQuality';
import { statsClockRunning, STATS_INTERVAL_MS } from '../realtime/statsClock';

function fakeQuality(partial: Partial<QualitySnapshot> = {}) {
  let snapshot: QualitySnapshot = {
    camera: 'auto',
    screen: 'standard',
    screenNext: false,
    viewer: 'auto',
    tiles: {},
    ...partial,
  };
  const quality = {
    subscribe: () => () => undefined,
    getSnapshot: () => snapshot,
    setCamera: vi.fn(async () => undefined),
    setScreen: vi.fn(async () => undefined),
    setViewer: vi.fn(),
    setTile: vi.fn(),
    request: vi.fn(),
  } satisfies CallQuality;
  return { quality, set: (next: QualitySnapshot) => (snapshot = next) };
}

afterEach(cleanup);

describe('QualityDialog', () => {
  it('shows the three groups and calls the session with the right choice', () => {
    const { quality } = fakeQuality();
    render(<QualityDialog quality={quality} sharing={false} cameraOn onClose={() => undefined} />);
    expect(screen.getByRole('radiogroup', { name: 'Your camera quality' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Your screen share quality' })).toBeTruthy();
    expect(screen.getByRole('radiogroup', { name: 'Quality you receive' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Low (180p)' }));
    expect(quality.setCamera).toHaveBeenCalledWith('low');
    fireEvent.click(screen.getByRole('radio', { name: '1080p · 60 fps' }));
    expect(quality.setScreen).toHaveBeenCalledWith('p1080f60');
    fireEvent.click(screen.getByRole('radio', { name: 'High' }));
    expect(quality.setViewer).toHaveBeenCalledWith('high');
  });

  it('says a running share applies the new quality next time', () => {
    const { quality } = fakeQuality({ screenNext: true });
    render(<QualityDialog quality={quality} sharing cameraOn={false} onClose={() => undefined} />);
    expect(screen.getByText(/applies the next time you share/i)).toBeTruthy();
  });
});

describe('tile quality', () => {
  function Probe({ compact = false, visible = true }: { compact?: boolean; visible?: boolean }) {
    const track = { attach: () => undefined, detach: () => undefined };
    const q = useTileQuality('camera', 'p1', track, {
      visible,
      compact,
      maximized: false,
      isLocal: false,
    });
    return (
      <TileQualityMenu name="Ann" own={q.own} choice={q.choice} onSet={q.set} className="top-0" />
    );
  }

  it('requests the chosen layer for a large tile and low for a small one', () => {
    const { quality } = fakeQuality({ viewer: 'high' });
    const { rerender } = render(
      <QualityContext.Provider value={quality}>
        <Probe />
      </QualityContext.Provider>,
    );
    expect(quality.request).toHaveBeenLastCalledWith('p1', 'camera', 'high');
    rerender(
      <QualityContext.Provider value={quality}>
        <Probe compact />
      </QualityContext.Provider>,
    );
    expect(quality.request).toHaveBeenLastCalledWith('p1', 'camera', 'low');
  });

  it('the per-tile menu sets one tile choice', () => {
    const { quality } = fakeQuality();
    render(
      <QualityContext.Provider value={quality}>
        <Probe />
      </QualityContext.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Video quality for Ann' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Medium' }));
    expect(quality.setTile).toHaveBeenCalledWith('cam:p1', 'medium');
  });
});

describe('StatsChip', () => {
  it('reads resolution@fps on the shared clock and stops when inactive', () => {
    vi.useFakeTimers();
    const video = document.createElement('video');
    Object.defineProperty(video, 'videoWidth', { value: 1280 });
    Object.defineProperty(video, 'videoHeight', { value: 720 });
    const track = {
      attach: () => undefined,
      detach: () => undefined,
      mediaStreamTrack: { getSettings: () => ({ frameRate: 30 }) } as unknown as MediaStreamTrack,
    };
    const ref = { current: video };
    const { rerender } = render(<StatsChip videoRef={ref} track={track} active />);
    expect(screen.getByRole('img', { name: 'Video size 1280x720@30' })).toBeTruthy();
    expect(statsClockRunning()).toBe(true);
    rerender(<StatsChip videoRef={ref} track={track} active={false} />);
    expect(screen.queryByRole('img')).toBeNull();
    expect(statsClockRunning()).toBe(false);
    act(() => {
      vi.advanceTimersByTime(STATS_INTERVAL_MS);
    });
    vi.useRealTimers();
  });
});
