// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HistoryEntry, HistorySessionSummary } from '@hostbridge/shared';
import type { ChatSource } from './chatSource';
import { ChatPanel } from './ChatPanel';

afterEach(cleanup);

const chat = (send = vi.fn(async () => undefined)): ChatSource =>
  ({
    subscribe: () => () => undefined,
    getSnapshot: () => SNAP,
    setOpen: () => undefined,
    send,
  }) as unknown as ChatSource;
const SNAP = { items: [], chatClosed: false, ownerIdentity: null, saving: undefined, note: null };

const meeting: HistorySessionSummary = {
  session: 's1',
  start: 1000,
  end: 2000,
  count: 2,
  answers: 1,
};
const entries: HistoryEntry[] = [
  { t: 1, kind: 'line', who: 'Ann', src: 'mic', text: 'Why?' },
  { t: 2, kind: 'answer', who: 'AI', src: 'mic', text: 'Because.', q: 'Why?' },
];

const openPopup = () => fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
const tab = (name: string) => screen.getByRole('tab', { name });

describe('chat attach popup', () => {
  it('shows the clip without history and switches between Emoji and Subtitles', async () => {
    render(<ChatPanel chat={chat()} />);
    expect(screen.queryByRole('button', { name: 'Add emoji' })).toBeNull();
    openPopup();
    expect(tab('Emoji').getAttribute('aria-selected')).toBe('true');
    expect(tab('Subtitles').getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('group', { name: 'Emoji' })).toBeTruthy();
    fireEvent.click(tab('Subtitles'));
    expect(tab('Subtitles').getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('group', { name: 'Emoji' })).toBeNull();
    expect(screen.getByText(/Settings > Subtitles/)).toBeTruthy();
    fireEvent.keyDown(tab('Subtitles'), { key: 'ArrowLeft' });
    expect(tab('Emoji').getAttribute('aria-selected')).toBe('true');
  });

  it('inserts an emoji at the cursor and keeps the popup open', () => {
    render(<ChatPanel chat={chat()} />);
    openPopup();
    fireEvent.click(screen.getByRole('button', { name: 'thumbs up' }));
    expect((screen.getByLabelText('Message everyone') as HTMLTextAreaElement).value).toBe('👍');
    expect(screen.getByRole('dialog', { name: 'Attach' })).toBeTruthy();
  });

  it('closes with Escape and returns focus to the clip', () => {
    render(<ChatPanel chat={chat()} />);
    const clip = screen.getByRole('button', { name: 'Attach' });
    fireEvent.click(clip);
    fireEvent.keyDown(tab('Emoji'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(clip);
  });

  it('explains an empty history', async () => {
    const history = { sessions: vi.fn(async () => []), get: vi.fn() };
    render(<ChatPanel chat={chat()} historyCode="ABCDE-FGHJK" history={history} />);
    openPopup();
    fireEvent.click(tab('Subtitles'));
    await screen.findByText(/Nothing saved yet/);
    expect(screen.getByText(/Settings > Subtitles/)).toBeTruthy();
  });

  it('shows saved meetings as tiles and sends only what was said by default', async () => {
    const send = vi.fn(async () => undefined);
    const history = { sessions: vi.fn(async () => [meeting]), get: vi.fn(async () => entries) };
    render(<ChatPanel chat={chat(send)} historyCode="ABCDE-FGHJK" history={history} />);
    openPopup();
    fireEvent.click(tab('Subtitles'));
    const tile = await screen.findByRole('button', { name: /1 line · 1 answer/ });
    expect(await screen.findByText(/Ann: Why\?/)).toBeTruthy();
    expect(screen.getByText('Has answers')).toBeTruthy();
    fireEvent.click(tile);
    await screen.findByText(/1 item will be sent in 1 message/);
    expect(
      screen.getByRole('switch', { name: 'Include answers' }).getAttribute('aria-checked'),
    ).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: /Send subtitles/ }));
    await screen.findByText('Sent to the chat.');
    expect(send).toHaveBeenCalledWith('Ann: Why?');
  });

  it('adds the answers when Include answers is turned on', async () => {
    const send = vi.fn(async () => undefined);
    const history = { sessions: vi.fn(async () => [meeting]), get: vi.fn(async () => entries) };
    render(<ChatPanel chat={chat(send)} historyCode="ABCDE-FGHJK" history={history} />);
    openPopup();
    fireEvent.click(tab('Subtitles'));
    fireEvent.click(await screen.findByRole('button', { name: /1 line · 1 answer/ }));
    await screen.findByText(/1 item will be sent/);
    fireEvent.click(screen.getByRole('switch', { name: 'Include answers' }));
    fireEvent.click(screen.getByRole('button', { name: /Send subtitles/ }));
    await screen.findByText('Sent to the chat.');
    expect(send).toHaveBeenCalledWith('Q: Why? A: Because.');
  });
});
