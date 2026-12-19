// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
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
    expect(screen.queryByRole('img', { name: /subtitles/ })).toBeNull();
  });
});

describe('VideoTile hover overlay', () => {
  it('has the name and status icons, shown on hover or focus only', () => {
    render(<VideoTile participant={bob} />);
    const label = screen.getByText('Bob').closest('figcaption');
    expect(label?.className).toContain('opacity-0');
    expect(label?.className).toContain('group-hover:opacity-100');
    expect(label?.className).toContain('group-focus-within:opacity-100');
    // The name shortens with an ellipsis; the icons next to it never do.
    expect(screen.getByText('Bob').className).toContain('truncate');
    expect(screen.getByRole('img', { name: 'Microphone muted' }).className).toContain('shrink-0');
    expect(screen.getByRole('img', { name: 'Microphone muted' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Camera off' })).toBeTruthy();
  });

  it('shows mic and camera on when tracks are live', () => {
    const track = { attach: () => undefined, detach: () => undefined };
    render(<VideoTile participant={{ ...bob, audioTrack: track, videoTrack: track }} />);
    expect(screen.getByRole('img', { name: 'Microphone on' })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Camera on' })).toBeTruthy();
  });

  it('draws no overlay at all while locked', () => {
    render(<VideoTile participant={bob} hideLabel />);
    expect(screen.queryByText('Bob')).toBeNull();
    expect(screen.queryByRole('img', { name: 'Microphone muted' })).toBeNull();
  });

  it('draws no buttons or share badge while locked', () => {
    render(
      <VideoTile
        participant={{ ...bob, shareAvailable: true }}
        hideLabel
        canPin
        onPin={() => undefined}
        canShare
        onToggleShare={() => undefined}
        onToggleMaximize={() => undefined}
      />,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByText('Sharing')).toBeNull();
  });
});

describe('VideoTile pin button', () => {
  it('toggles with the person id', () => {
    const onPin = vi.fn();
    render(<VideoTile participant={bob} canPin onPin={onPin} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pin Bob' }));
    expect(onPin).toHaveBeenCalledWith('user:b');
  });

  it('refuses a pin when the main area is full, with a reason', () => {
    const onPin = vi.fn();
    render(<VideoTile participant={bob} canPin pinDisabled onPin={onPin} />);
    const button = screen.getByRole('button', { name: 'Pin Bob' });
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(button.getAttribute('title')).toMatch(/Only 4 can be pinned/);
    fireEvent.click(button);
    expect(onPin).not.toHaveBeenCalled();
  });

  it('still lets a pinned tile be unpinned when full', () => {
    const onPin = vi.fn();
    render(<VideoTile participant={bob} canPin pinDisabled pinned onPin={onPin} />);
    fireEvent.click(screen.getByRole('button', { name: 'Unpin Bob' }));
    expect(onPin).toHaveBeenCalledWith('user:b');
  });
});
