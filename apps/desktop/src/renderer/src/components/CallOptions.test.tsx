// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CallQuality, QualitySnapshot } from '../realtime/callQuality';
import { DEFAULT_SUBTITLE_PREFS, type SubtitlePrefs } from '@hostbridge/shared';
import { SUBTITLE_PREFS_CHANGED } from '../hooks/useSubtitlePrefs';
import { CallOptions } from './CallOptions';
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

describe('CallOptions', () => {
  function open(quality: CallQuality, extra: object = {}) {
    const props = {
      devices: {
        list: vi.fn(async () => ({
          audioInputs: [{ id: 'm2', label: 'USB microphone' }],
          audioOutputs: [],
          videoInputs: [],
        })),
        set: vi.fn(),
      },
      selected: { audioInput: null, audioOutput: null, videoInput: null },
      sharing: false,
      cameraOn: true,
      onOpenSettings: vi.fn(),
      onClose: vi.fn(),
      ...extra,
    };
    render(<CallOptions {...props} quality={quality} />);
    return props;
  }

  it('changes the video quality of this call', () => {
    const { quality } = fakeQuality();
    open(quality);
    fireEvent.click(screen.getByRole('radio', { name: 'Low (180p)' }));
    expect(quality.setCamera).toHaveBeenCalledWith('low');
    fireEvent.click(screen.getByRole('radio', { name: '1080p · 60 fps' }));
    expect(quality.setScreen).toHaveBeenCalledWith('p1080f60');
    fireEvent.click(screen.getByRole('radio', { name: 'High' }));
    expect(quality.setViewer).toHaveBeenCalledWith('high');
  });

  it('says a running share applies the new quality next time', () => {
    open(fakeQuality({ screenNext: true }).quality, { sharing: true });
    expect(screen.getByText(/applies the next time you share/i)).toBeTruthy();
  });

  it('switches the microphone and leads to the full Settings', async () => {
    const { devices, onOpenSettings } = open(fakeQuality().quality);
    await act(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: /^Microphone/ }));
    fireEvent.click(screen.getByRole('option', { name: 'USB microphone' }));
    expect(devices.set).toHaveBeenCalledWith('audioinput', 'm2');
    fireEvent.click(screen.getByRole('button', { name: 'All settings' }));
    expect(onOpenSettings).toHaveBeenCalled();
  });

  it('changes whose voice gets subtitles, and tells the running call at once', async () => {
    let saved: SubtitlePrefs = { ...DEFAULT_SUBTITLE_PREFS };
    vi.stubGlobal('hostbridge', {
      history: {
        getSubtitlePrefs: async () => saved,
        setSubtitlePrefs: async (next: SubtitlePrefs) => (saved = next),
      },
    });
    const told = vi.fn();
    window.addEventListener(SUBTITLE_PREFS_CHANGED, told);
    open(fakeQuality().quality);
    const mine = await screen.findByRole('switch', { name: 'My own voice' });
    // Something else was saved meanwhile: this change must not undo it.
    saved = { ...saved, autoCopyLines: true };
    await act(async () => fireEvent.click(mine));
    expect(saved.subtitleMyVoice).toBe(!DEFAULT_SUBTITLE_PREFS.subtitleMyVoice);
    expect(saved.autoCopyLines).toBe(true);
    expect(told).toHaveBeenCalledTimes(1);
    window.removeEventListener(SUBTITLE_PREFS_CHANGED, told);
    vi.unstubAllGlobals();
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
