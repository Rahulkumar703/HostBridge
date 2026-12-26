// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IncomingCallPrompt } from './IncomingCallPrompt';
import { useIncomingCall } from '../../hooks/useIncomingCall';
import type { AlertPrefs } from '../../messaging/alertPrefs';
import type { IncomingCall } from '../../messaging/incomingCall';
import { DmStore, type DmStoreApi } from '../../messaging/dmStore';
import { ME, conv, fakeApi, msg } from '../../messaging/fixtures';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const call: IncomingCall = {
  messageId: '8',
  conversationId: 'c',
  roomCode: 'ABCDEFGHJK',
  media: 'voice',
  callerName: 'Ana',
  endsAt: Date.now() + 60_000,
};

describe('IncomingCallPrompt', () => {
  it('focuses Accept and accepts', async () => {
    const onAccept = vi.fn();
    render(
      <IncomingCallPrompt call={call} inCall={false} onAccept={onAccept} onDecline={vi.fn()} />,
    );
    expect(screen.getByRole('alertdialog', { name: 'Incoming voice call from Ana' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Ana' })).toBeTruthy();
    expect(screen.getByText('Ringing…')).toBeTruthy();
    const accept = screen.getByRole('button', { name: 'Accept' });
    expect(document.activeElement).toBe(accept);
    expect(screen.queryByRole('button', { name: 'Accept as voice' })).toBeNull();
    fireEvent.click(accept);
    expect(onAccept).toHaveBeenCalledWith(call, 'voice');
  });
  it('offers Accept as video and Accept as voice for a video call', () => {
    const onAccept = vi.fn();
    const video = { ...call, media: 'video' as const };
    render(
      <IncomingCallPrompt call={video} inCall={false} onAccept={onAccept} onDecline={vi.fn()} />,
    );
    const asVideo = screen.getByRole('button', { name: 'Accept as video' });
    expect(document.activeElement).toBe(asVideo);
    fireEvent.click(asVideo);
    fireEvent.click(screen.getByRole('button', { name: 'Accept as voice' }));
    expect(onAccept).toHaveBeenNthCalledWith(1, video, 'video');
    expect(onAccept).toHaveBeenNthCalledWith(2, video, 'voice');
  });
  it('declines with the button and with Escape', async () => {
    const onDecline = vi.fn();
    render(
      <IncomingCallPrompt call={call} inCall={false} onAccept={vi.fn()} onDecline={onDecline} />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Decline/ }));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(onDecline).toHaveBeenCalledTimes(2);
  });
  it('is drawn into document.body above everything (z-55), not inside its parent', () => {
    const { container } = render(
      <IncomingCallPrompt call={call} inCall={false} onAccept={vi.fn()} onDecline={vi.fn()} />,
    );
    const overlay = screen.getByRole('alertdialog');
    expect(container.contains(overlay)).toBe(false);
    expect(overlay.parentElement).toBe(document.body);
    expect(overlay.className).toContain('z-[55]');
  });
  it('busy non-host: no Accept, no Add, only Decline', () => {
    const onAddToCall = vi.fn();
    render(
      <IncomingCallPrompt
        call={call}
        inCall
        onAccept={vi.fn()}
        onDecline={vi.fn()}
        onAddToCall={onAddToCall}
      />,
    );
    expect(screen.getByText('You are in a call')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add to this call' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /Decline/ }));
  });
  it('busy host: Add to this call sends once; Decline still works; no Accept', () => {
    const onAddToCall = vi.fn();
    const onDecline = vi.fn();
    render(
      <IncomingCallPrompt
        call={call}
        inCall
        isHost
        onAccept={vi.fn()}
        onDecline={onDecline}
        onAddToCall={onAddToCall}
      />,
    );
    expect(screen.queryByRole('button', { name: /Accept/ })).toBeNull();
    const add = screen.getByRole('button', { name: 'Add to this call' });
    expect(document.activeElement).toBe(add);
    fireEvent.click(add);
    fireEvent.click(add);
    expect(onAddToCall).toHaveBeenCalledTimes(1);
    expect(onAddToCall).toHaveBeenCalledWith(call);
    fireEvent.click(screen.getByRole('button', { name: /Decline/ }));
    expect(onDecline).toHaveBeenCalledWith(call);
  });
});

describe('useIncomingCall', () => {
  function storeWithInvite(): DmStoreApi {
    const api = fakeApi();
    const invite = msg('8', {
      kind: 'call_invite',
      text: null,
      roomCode: 'ABCDEFGHJK',
      callMedia: 'voice',
    });
    api.conversations.mockResolvedValue([conv({ lastMessage: invite })]);
    api.messages.mockResolvedValue({ messages: [invite], nextBefore: null });
    return new DmStore({
      api,
      getAccessToken: async () => 't',
      refreshAccessToken: async () => 't',
      signOut: vi.fn(),
    });
  }
  const ON = { popup: true, notifications: true, hiddenCheck: true, sounds: false };
  async function setup(windowShown: boolean, alerts: AlertPrefs = ON) {
    const dm = storeWithInvite();
    dm.start(ME);
    await dm.loadMessages(conv().id);
    return renderHook(() => useIncomingCall({ dm, myId: ME, windowShown, alerts }));
  }

  it('reports the ringing call, and dismiss removes it for that message id', async () => {
    const { result } = await setup(true);
    expect(result.current.call?.messageId).toBe('8');
    act(() => result.current.dismiss('8'));
    expect(result.current.call).toBeNull();
  });
  it('raises one notification when the window is hidden', async () => {
    const created: Array<{ title: string; options: unknown }> = [];
    class FakeNotification {
      static permission = 'granted';
      onclick: (() => void) | null = null;
      constructor(title: string, options: unknown) {
        created.push({ title, options });
      }
      close() {}
    }
    vi.stubGlobal('Notification', FakeNotification);
    const { rerender } = await setup(false);
    rerender();
    expect(created).toHaveLength(1);
    expect(created[0]?.title).toBe('Ana is calling');
    // Caller name only: no body text, no sound (ADR-0029).
    expect(created[0]?.options).toEqual({ tag: '8', silent: true });
  });
  it('shows no call and creates no Notification while the popup switch is off', async () => {
    const spy = vi.fn();
    vi.stubGlobal('Notification', Object.assign(spy, { permission: 'granted' }));
    const off = { popup: false, notifications: true, hiddenCheck: true, sounds: false };
    const { result, rerender } = await setup(false, off);
    rerender();
    expect(result.current.call).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });
  it('shows the call but creates no Notification while the notifications switch is off', async () => {
    const spy = vi.fn();
    vi.stubGlobal('Notification', Object.assign(spy, { permission: 'granted' }));
    const { result, rerender } = await setup(false, { ...ON, notifications: false });
    rerender();
    expect(result.current.call?.messageId).toBe('8');
    expect(spy).not.toHaveBeenCalled();
  });
  it('raises no notification while the window is shown', async () => {
    const spy = vi.fn();
    vi.stubGlobal('Notification', Object.assign(spy, { permission: 'granted' }));
    await setup(true);
    expect(spy).not.toHaveBeenCalled();
  });
});
