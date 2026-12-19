// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { SubtitleCard } from '@hostbridge/shared';
import { SubtitleCardView } from './messaging/SubtitleCardView';
import { SendToChat } from './SendToChat';
import { SubtitleSenderContext } from '../messaging/SubtitleSenderContext';
import type { SubtitleSender } from '../messaging/subtitleSender';
import type { CardSourceLine } from '../subtitles/subtitleCard';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const many: SubtitleCard = {
  lines: Array.from({ length: 6 }, (_, i) => ({
    speaker: i < 3 ? 'Ann' : 'Bo',
    source: i < 3 ? ('microphone' as const) : ('screen' as const),
    text: `a long sentence number ${i} that must never be cut ${'word '.repeat(30)}`,
    atMs: i * 4000,
  })),
  startedAt: '2026-12-01T10:00:00.000Z',
};

describe('SubtitleCardView', () => {
  it('shows the header, every line in full, badges and relative times', () => {
    render(<SubtitleCardView card={many} time="10:42 AM" />);
    expect(screen.getByText(/Subtitles · 6 lines · 10:42 AM/)).toBeTruthy();
    expect(screen.getAllByText(/must never be cut/)).toHaveLength(6);
    expect(screen.getByLabelText('Microphone')).toBeTruthy();
    expect(screen.getByLabelText('Shared screen')).toBeTruthy();
    expect(screen.getByText('0:20')).toBeTruthy();
  });

  it('expands with Show all and collapses again', () => {
    render(<SubtitleCardView card={many} time="10:42 AM" />);
    const button = screen.getByRole('button', { name: 'Show all' });
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: 'Show less' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
  });

  it('has no Show all for a short card', () => {
    render(<SubtitleCardView card={{ ...many, lines: many.lines.slice(0, 2) }} time="1:00 PM" />);
    expect(screen.queryByRole('button', { name: 'Show all' })).toBeNull();
  });

  it('copies the text through the clipboard bridge', async () => {
    const copySubtitleText = vi.fn(async () => undefined);
    window.hostbridge = { copySubtitleText } as unknown as typeof window.hostbridge;
    render(<SubtitleCardView card={many} time="10:42 AM" />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy subtitles' }));
    await waitFor(() => expect(copySubtitleText).toHaveBeenCalledTimes(1));
    const text = (copySubtitleText.mock.calls[0] as unknown as [string])[0];
    expect(text).toContain('Ann: a long sentence number 0');
    expect(await screen.findByText('Copied')).toBeTruthy();
  });
});

const lines: CardSourceLine[] = [
  { speaker: 'Ann', source: 'microphone', text: 'hello there', at: 1000 },
  { speaker: 'Bo', source: 'screen', text: 'second line', at: 3000 },
];

function withSender(sender: SubtitleSender | null, code: string | null) {
  return render(
    <SubtitleSenderContext.Provider value={sender}>
      <SendToChat code={code} hasLines getLines={() => lines} />
    </SubtitleSenderContext.Provider>,
  );
}

describe('SendToChat', () => {
  const sender = (): SubtitleSender => ({
    isLive: () => true,
    send: vi.fn(async () => ({ ok: true as const, live: true })),
  });

  it('is hidden for guests (no sender) and when the room code is unknown', () => {
    withSender(null, 'ABCDE-FGHJK');
    expect(screen.queryByRole('button', { name: /send subtitles/i })).toBeNull();
    cleanup();
    withSender(sender(), null);
    expect(screen.queryByRole('button', { name: /send subtitles/i })).toBeNull();
  });

  it('sends the chosen lines of the room and confirms', async () => {
    const s = sender();
    withSender(s, 'ABCDE-FGHJK');
    fireEvent.click(screen.getByRole('button', { name: 'Send subtitles to the chat' }));
    fireEvent.click(await screen.findByLabelText(/second line/));
    fireEvent.click(screen.getByRole('button', { name: /Send to chat/ }));
    await screen.findByText(/Sent to the chat/);
    expect(s.send).toHaveBeenCalledTimes(1);
    const [code, card] = (s.send as ReturnType<typeof vi.fn>).mock.calls[0] as [
      string,
      SubtitleCard,
    ];
    expect(code).toBe('ABCDE-FGHJK');
    expect(card.lines.map((l) => l.text)).toEqual(['hello there']);
  });

  it('shows the friendly message when sending fails', async () => {
    const s: SubtitleSender = {
      isLive: () => false,
      send: vi.fn(async () => ({
        ok: false as const,
        message: 'You are sending too fast.',
        live: false,
      })),
    };
    withSender(s, 'ABCDE-FGHJK');
    fireEvent.click(screen.getByRole('button', { name: 'Send subtitles to the chat' }));
    fireEvent.click(await screen.findByRole('button', { name: /Send to chat/ }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/too fast/);
  });
});

describe('MessageList subtitle message', () => {
  it('renders a stored subtitle message as a card', async () => {
    const { MessageList } = await import('./messaging/MessageList');
    render(
      <MessageList
        messages={[
          {
            id: '1',
            conversationId: '33333333-3333-4333-8333-333333333333',
            senderId: '22222222-2222-4222-8222-222222222222',
            kind: 'subtitle',
            text: 'Subtitles (6 lines)',
            roomCode: null,
            callMedia: null,
            clientId: '44444444-4444-4444-8444-444444444444',
            createdAt: new Date().toISOString(),
            subtitle: many,
          },
        ]}
        myId="x"
        myName="Me"
        peerName="Ann"
        hasOlder={false}
        callsDisabled={false}
        onLoadOlder={() => undefined}
        onRetry={() => undefined}
        onJoin={() => undefined}
        onCallBack={() => undefined}
      />,
    );
    expect(screen.getByRole('article', { name: /Subtitles, 6 lines/ })).toBeTruthy();
  });
});
