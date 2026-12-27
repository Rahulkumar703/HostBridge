// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLOSED_BROWSER_STATE } from '@hostbridge/shared';
import type { AttachableTrack, CallState, ParticipantView } from '../realtime/types';
import { CallView } from './CallView';

afterEach(cleanup);

const track: AttachableTrack = { attach: vi.fn(), detach: vi.fn() } as unknown as AttachableTrack;
const person = (id: string, extra: Partial<ParticipantView> = {}): ParticipantView => ({
  id,
  name: id,
  isLocal: id === 'Me',
  videoTrack: null,
  audioTrack: null,
  shareAvailable: false,
  shareTrack: null,
  shareAudioTrack: null,
  ...extra,
});

const state = (extra: Partial<CallState> = {}): CallState => ({
  status: 'connected',
  micEnabled: true,
  micAllowed: true,
  cameraEnabled: false,
  cameraAllowed: true,
  sharing: false,
  watching: [],
  participants: [person('Me')],
  selectedDevices: { audioInput: null, audioOutput: null, videoInput: null },
  error: null,
  ...extra,
});

const snapshot = { subtitlesOn: [] as string[], unread: 0 };
const chat = {
  subscribe: () => () => undefined,
  getSnapshot: () => snapshot,
} as unknown as ComponentProps<typeof CallView>['chat'];

const browser = () => ({
  state: { ...CLOSED_BROWSER_STATE, open: true },
  navigate: vi.fn(async () => true),
  command: vi.fn(),
  setBounds: vi.fn(),
  onClose: vi.fn(),
});

function props(extra: Partial<ComponentProps<typeof CallView>> = {}) {
  return {
    state: state(),
    roomCode: 'ABCDEFGHJK',
    participantsOpen: false,
    sidebarTab: 'people' as const,
    chat,
    pinnedIds: [],
    onTogglePin: vi.fn(),
    locked: false,
    owner: null,
    onToggleMicrophone: vi.fn(),
    onToggleCamera: vi.fn(),
    onStartShare: vi.fn(),
    onStopShare: vi.fn(),
    onWatch: vi.fn(),
    onUnwatch: vi.fn(),
    onLeave: vi.fn(),
    devices: {
      list: vi.fn(async () => ({ audioInputs: [], audioOutputs: [], videoInputs: [] })),
      set: vi.fn(),
    },
    onOpenSettings: vi.fn(),
    ...extra,
  };
}

describe('CallView and browser mode', () => {
  it('without the prop shows the tiles and the waiting note', () => {
    render(<CallView {...props()} />);
    expect(screen.getByLabelText('Your video, Me')).toBeTruthy();
    expect(screen.getByTestId('waiting-note')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Browser' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Leave' }).getAttribute('title')).toBeNull();
  });

  it('replaces the tiles, drops the waiting note and keeps the sound, the code and the call bar', () => {
    const participants = [person('Me'), person('Sam', { audioTrack: track })];
    const view = render(<CallView {...props({ state: state({ participants }) })} />);
    const audio = screen.getByTestId('audio-Sam');
    view.rerender(<CallView {...props({ state: state({ participants }), browser: browser() })} />);
    expect(screen.getByRole('region', { name: 'Browser' })).toBeTruthy();
    expect(screen.queryByLabelText('Video of Sam')).toBeNull();
    expect(screen.getByTestId('audio-Sam')).toBe(audio); // not remounted
    expect(screen.getByRole('button', { name: 'Leave' }).getAttribute('title')).toBe('Leave');
    expect(screen.getByRole('button', { name: 'Copy invite link' })).toBeTruthy();
    view.rerender(<CallView {...props()} />);
    expect(screen.queryByTestId('waiting-note')).toBeTruthy();
  });

  it('keeps a watched share audible, and its tile leaves the browser instead of unwatching', () => {
    const participants = [
      person('Me'),
      person('Sam', { shareAvailable: true, shareTrack: track, shareAudioTrack: track }),
    ];
    const pane = browser();
    const all = props({
      state: state({ participants, watching: ['Sam'] }),
      browser: pane,
      participantsOpen: true,
    });
    render(<CallView {...all} />);
    expect(screen.getByTestId('share-audio-Sam')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /screen/i, pressed: true }));
    expect(pane.onClose).toHaveBeenCalled();
    expect(all.onUnwatch).not.toHaveBeenCalled();
  });

  it('keeps connection status outside the box, and no Stop sharing row over the locked website', () => {
    const all = props({
      state: state({ status: 'reconnecting', sharing: true }),
      browser: browser(),
      locked: true,
    });
    render(<CallView {...all} />);
    const box = screen.getByTestId('browser-box');
    const status = screen.getByRole('status');
    expect(box.contains(status)).toBe(false);
    expect(screen.getByRole('region', { name: 'Browser' }).contains(status)).toBe(true);
    expect(screen.queryByRole('button', { name: 'Stop sharing' })).toBeNull(); // in the title bar
  });

  it('locking keeps the browser in full window without its address bar', () => {
    const pane = browser();
    const view = render(<CallView {...props({ browser: pane })} />);
    const region = () => screen.getByRole('region', { name: 'Call' });
    fireEvent.click(
      within(screen.getByTestId('browser-bar')).getByRole('button', { name: 'Full window' }),
    );
    view.rerender(<CallView {...props({ browser: pane, locked: true })} />);
    expect(region().className).toContain('fixed');
    expect(screen.getByTestId('browser-bar').hidden).toBe(true);
    // Escape only unlocks (the app does that): the full window stays.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(region().className).toContain('fixed');
    view.rerender(<CallView {...props({ browser: pane })} />);
    expect(region().className).toContain('fixed');
    expect(screen.getByTestId('browser-bar').hidden).toBe(false);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(region().className).not.toContain('fixed');
  });

  it('full window covers the call, drops the sidebar, and Escape leaves it', () => {
    const onFull = vi.fn();
    const pane = browser();
    const view = render(
      <CallView
        {...props({ browser: pane, participantsOpen: true, onFullWindowChange: onFull })}
      />,
    );
    const region = () => screen.getByRole('region', { name: 'Call' });
    fireEvent.click(
      within(screen.getByTestId('browser-bar')).getByRole('button', { name: 'Full window' }),
    );
    expect(region().className).toContain('fixed inset-x-0 top-(--title-bar) bottom-0');
    expect(screen.queryByLabelText('Your video, Me')).toBeNull();
    expect(screen.getByTestId('control-bar').hidden).toBe(true);
    expect(screen.getByTestId('browser-bar')).toBeTruthy();
    expect(onFull).toHaveBeenLastCalledWith(true, expect.any(Function));
    // The call buttons come when the mouse reaches the website's bottom edge, like the bar on top.
    const at = (pointer: 'bottom') =>
      view.rerender(
        <CallView
          {...props({
            browser: { ...pane, state: { ...pane.state, pointer } },
            participantsOpen: true,
          })}
        />,
      );
    at('bottom');
    expect(screen.getByTestId('control-bar').hidden).toBe(false);
    expect(screen.getByRole('button', { name: 'Leave' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(region().className).not.toContain('fixed');
    expect(pane.command).not.toHaveBeenCalled();
  });

  it('a website full screen has no address bar, and the layout before comes back', () => {
    const pane = browser();
    const full = { ...pane, state: { ...pane.state, fullScreen: true } };
    const view = render(<CallView {...props({ browser: pane })} />);
    view.rerender(<CallView {...props({ browser: full })} />);
    expect(screen.queryByTestId('browser-bar')).toBeNull();
    expect(screen.getByRole('region', { name: 'Call' }).className).toContain('fixed');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(pane.command).toHaveBeenCalledWith('exitFullScreen');
    view.rerender(<CallView {...props({ browser: pane })} />);
    expect(screen.getByTestId('browser-bar')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Call' }).className).not.toContain('fixed');
  });

  it('sends subtitles out to their own window instead of drawing them here', () => {
    const sendOut = vi.fn();
    const captions = {
      lines: [{ id: '1', sourceId: 'mic:Me', text: 'hello', final: true }],
      status: { state: 'on' },
      nameOf: () => 'Me',
      position: null,
      onMove: vi.fn(),
      onOpenSettings: vi.fn(),
      sendOut,
    } as unknown as NonNullable<ComponentProps<typeof CallView>['captions']>;
    const view = render(<CallView {...props({ captions })} />);
    expect(sendOut).toHaveBeenLastCalledWith([{ name: '', tone: 0, text: 'hello' }]);
    expect(screen.queryByTestId('caption-row')).toBeNull();
    view.rerender(<CallView {...props()} />);
    expect(sendOut).toHaveBeenLastCalledWith([]);
  });
});
