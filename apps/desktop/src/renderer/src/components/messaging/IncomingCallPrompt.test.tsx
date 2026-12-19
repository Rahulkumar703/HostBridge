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
    expect(screen.getByRole('alertdialog', { name: 'Incoming voice call' })).toBeTruthy();
    expect(screen.getByText('Ana is calling (voice call)')).toBeTruthy();
    const accept = screen.getByRole('button', { name: /Accept/ });
    expect(document.activeElement).toBe(accept);
    fireEvent.click(accept);
    expect(onAccept).toHaveBeenCalledWith(call);
  });
  it('declines with the button and with Escape', async () => {
    const onDecline = vi.fn();
    render(
      <IncomingCallPrompt call={call} inCall={false} onAccept={vi.fn()} onDecline={onDecline} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));
    fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
    expect(onDecline).toHaveBeenCalledTimes(2);
  });
  it('in a call shows a banner with Accept disabled and a hint', () => {
    render(<IncomingCallPrompt call={call} inCall onAccept={vi.fn()} onDecline={vi.fn()} />);
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect((screen.getByRole('button', { name: 'Accept' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('Finish your current call first')).toBeTruthy();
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
  const ON = { popup: true, notifications: true, hiddenCheck: true };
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
    const off = { popup: false, notifications: true, hiddenCheck: true };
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
