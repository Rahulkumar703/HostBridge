// @vitest-environment jsdom
import { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDialog } from './useDialog';
import { useTabKeys } from './useTabKeys';

afterEach(cleanup);

function Harness({ onClose }: { onClose(): void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>opener</button>
      {open && <Dialog onClose={() => setOpen(false)} outer={onClose} />}
    </>
  );
}

function Dialog({ onClose, outer }: { onClose(): void; outer(): void }) {
  const d = useDialog<HTMLDivElement>(() => {
    outer();
    onClose();
  });
  return (
    <div ref={d.ref} {...d.props} role="dialog" aria-label="d">
      <button>first</button>
      <button>last</button>
    </div>
  );
}

describe('useDialog', () => {
  it('focuses in, traps Tab, closes on Escape and returns focus', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByText('opener');
    opener.focus();
    fireEvent.click(opener);
    const first = screen.getByText('first');
    const last = screen.getByText('last');
    expect(document.activeElement).toBe(first);
    last.focus();
    fireEvent.keyDown(last, { key: 'Tab' });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(last);
    fireEvent.keyDown(last, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('ignores Escape on window when focus is outside the dialog', () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.click(screen.getByText('opener'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
  });
});

function Tabs() {
  const ids = ['a', 'b', 'c'] as const;
  const [cur, setCur] = useState<(typeof ids)[number]>('a');
  const onKeyDown = useTabKeys(ids, cur, setCur, (id) => `t-${id}`);
  return (
    <div role="tablist" onKeyDown={onKeyDown}>
      {ids.map((id) => (
        <button
          key={id}
          id={`t-${id}`}
          role="tab"
          aria-selected={cur === id}
          tabIndex={cur === id ? 0 : -1}
        >
          {id}
        </button>
      ))}
    </div>
  );
}

describe('useTabKeys', () => {
  it('moves with arrows, Home and End and keeps one tab stop', () => {
    render(<Tabs />);
    const tab = (n: string) => screen.getByRole('tab', { name: n });
    tab('a').focus();
    fireEvent.keyDown(tab('a'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('b'));
    expect(tab('b').getAttribute('aria-selected')).toBe('true');
    expect(tab('a').tabIndex).toBe(-1);
    fireEvent.keyDown(tab('b'), { key: 'End' });
    expect(document.activeElement).toBe(tab('c'));
    fireEvent.keyDown(tab('c'), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tab('a'));
    fireEvent.keyDown(tab('a'), { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(tab('c'));
    fireEvent.keyDown(tab('c'), { key: 'Home' });
    expect(document.activeElement).toBe(tab('a'));
  });
});

describe('VideoTile decoding', () => {
  it('detaches the track while the window is hidden and attaches it again on return', async () => {
    const { VideoTile } = await import('../components/VideoTile');
    const track = { attach: vi.fn(), detach: vi.fn() };
    const participant = {
      id: 'p',
      name: 'Pat',
      isLocal: false,
      videoTrack: track,
      audioTrack: null,
      shareAvailable: false,
      shareTrack: null,
      shareAudioTrack: null,
    };
    render(<VideoTile participant={participant} />);
    expect(track.attach).toHaveBeenCalledTimes(1);
    const state = vi.spyOn(document, 'visibilityState', 'get');
    state.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    expect(track.detach).toHaveBeenCalledTimes(1);
    state.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    expect(track.attach).toHaveBeenCalledTimes(2);
    state.mockRestore();
  });

  it('detaches video while main reports the window hidden or minimized, and attaches on show', async () => {
    const { VideoTile } = await import('../components/VideoTile');
    let emit: (visible: boolean) => void = () => undefined;
    const off = vi.fn();
    (window as unknown as { hostbridge: unknown }).hostbridge = {
      onWindowVisibility: (l: (s: { visible: boolean }) => void) => {
        emit = (visible) => act(() => l({ visible }));
        return off;
      },
    };
    const track = { attach: vi.fn(), detach: vi.fn() };
    const participant = {
      id: 'p',
      name: 'Pat',
      isLocal: false,
      videoTrack: track,
      audioTrack: null,
      shareAvailable: false,
      shareTrack: null,
      shareAudioTrack: null,
    };
    const view = render(<VideoTile participant={participant} />);
    expect(track.attach).toHaveBeenCalledTimes(1);
    emit(false); // hidden with the shortcut: document.visibilityState stays "visible"
    expect(track.detach).toHaveBeenCalledTimes(1);
    emit(true);
    expect(track.attach).toHaveBeenCalledTimes(2);
    // A tile that appears while the window is hidden (after a reconnect) must not decode either.
    emit(false);
    const late = { attach: vi.fn(), detach: vi.fn() };
    const second = render(
      <VideoTile participant={{ ...participant, id: 'q', videoTrack: late }} />,
    );
    expect(late.attach).not.toHaveBeenCalled();
    emit(true);
    expect(late.attach).toHaveBeenCalledTimes(1);
    second.unmount();
    view.unmount();
    expect(off).toHaveBeenCalled();
    delete (window as unknown as { hostbridge?: unknown }).hostbridge;
  });
});
