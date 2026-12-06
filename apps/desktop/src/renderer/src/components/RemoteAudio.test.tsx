// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ParticipantView } from '../realtime/types';
import { RemoteAudio } from './VideoTile';

afterEach(cleanup);

describe('RemoteAudio', () => {
  it('keeps remote audio attached to an autoplay audio element (subtitles only listen)', () => {
    const track = { attach: vi.fn(), detach: vi.fn() };
    const participant = { id: 'p1', audioTrack: track } as unknown as ParticipantView;
    const { unmount } = render(<RemoteAudio participant={participant} />);
    const element = screen.getByTestId('audio-p1') as HTMLAudioElement;
    expect(element.tagName).toBe('AUDIO');
    expect(element.autoplay).toBe(true);
    expect(track.attach).toHaveBeenCalledWith(element);
    unmount();
    expect(track.detach).toHaveBeenCalledWith(element);
  });

  it('muting silences the element but keeps the track attached and playing (subtitles keep working)', () => {
    const track = { attach: vi.fn(), detach: vi.fn() };
    const participant = { id: 'p1', audioTrack: track } as unknown as ParticipantView;
    const { rerender } = render(<RemoteAudio participant={participant} muted />);
    const element = screen.getByTestId('audio-p1') as HTMLAudioElement;
    expect(element.muted).toBe(true);
    expect(element.autoplay).toBe(true);
    expect(element.isConnected).toBe(true);
    expect(track.attach).toHaveBeenCalledTimes(1);
    rerender(<RemoteAudio participant={participant} muted={false} />);
    expect(element.muted).toBe(false);
    rerender(<RemoteAudio participant={participant} muted />);
    // Same element, never detached: the Web Audio feeder reads this track only while it is attached.
    expect(screen.getByTestId('audio-p1')).toBe(element);
    expect(track.detach).not.toHaveBeenCalled();
    expect(track.attach).toHaveBeenCalledTimes(1);
  });

  it('a person who joins while muted starts muted', () => {
    const track = { attach: vi.fn(), detach: vi.fn() };
    const participant = { id: 'p2', audioTrack: track } as unknown as ParticipantView;
    render(<RemoteAudio participant={participant} muted />);
    expect((screen.getByTestId('audio-p2') as HTMLAudioElement).muted).toBe(true);
  });
});
