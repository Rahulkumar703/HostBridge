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
});
