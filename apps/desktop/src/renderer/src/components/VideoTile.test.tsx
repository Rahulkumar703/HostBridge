// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { ParticipantView } from '../realtime/types';
import { VideoTile } from './VideoTile';

const bob: ParticipantView = {
  id: 'user:b',
  name: 'Bob',
  isLocal: false,
  videoTrack: null,
  audioTrack: null,
  shareAvailable: false,
  shareTrack: null,
  shareAudioTrack: null,
};

afterEach(cleanup);

describe('VideoTile subtitles indicator', () => {
  it('names the person whose subtitles are on', () => {
    render(<VideoTile participant={bob} subtitlesOn />);
    expect(screen.getByRole('img', { name: 'Bob has subtitles on' })).toBeTruthy();
  });

  it('shows nothing when subtitles are off', () => {
    render(<VideoTile participant={bob} />);
    expect(screen.queryByRole('img')).toBeNull();
  });
});
