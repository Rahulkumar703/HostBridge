// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useComputerSound } from './useComputerSound';

function fakeTrack() {
  return { stop: vi.fn(), addEventListener: vi.fn() };
}

describe('useComputerSound', () => {
  const arm = vi.fn(async () => undefined);
  const audio = fakeTrack();
  const video = fakeTrack();
  const stream = {
    getVideoTracks: () => [video],
    getAudioTracks: () => [audio],
    getTracks: () => [audio, video],
    removeTrack: vi.fn(),
  };
  const getDisplayMedia = vi.fn(async () => stream);

  beforeEach(() => {
    vi.clearAllMocks();
    (window as unknown as { hostbridge: unknown }).hostbridge = { armComputerSound: arm };
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getDisplayMedia },
      configurable: true,
    });
  });
  afterEach(() => {
    delete (window as unknown as { hostbridge?: unknown }).hostbridge;
  });

  it('does nothing while not wanted', () => {
    const { result } = renderHook(() => useComputerSound(false));
    expect(arm).not.toHaveBeenCalled();
    expect(getDisplayMedia).not.toHaveBeenCalled();
    expect(result.current.track).toBeNull();
  });

  it('arms, captures, drops video and keeps the audio; stops it when no longer wanted', async () => {
    const { result, rerender } = renderHook(({ on }) => useComputerSound(on), {
      initialProps: { on: true },
    });
    await waitFor(() => expect(result.current.track).toBe(audio));
    expect(arm).toHaveBeenCalledTimes(1);
    expect(getDisplayMedia).toHaveBeenCalledWith({
      video: true,
      audio: { restrictOwnAudio: true },
    });
    expect(video.stop).toHaveBeenCalled();
    expect(stream.removeTrack).toHaveBeenCalledWith(video);
    rerender({ on: false });
    expect(audio.stop).toHaveBeenCalled();
    expect(result.current.track).toBeNull();
  });

  it('flags a failure once and does not retry', async () => {
    getDisplayMedia.mockRejectedValueOnce(new Error('denied'));
    const { result } = renderHook(() => useComputerSound(true));
    await waitFor(() => expect(result.current.failed).toBe(true));
    await act(async () => undefined);
    expect(getDisplayMedia).toHaveBeenCalledTimes(1);
    expect(result.current.track).toBeNull();
  });
});
