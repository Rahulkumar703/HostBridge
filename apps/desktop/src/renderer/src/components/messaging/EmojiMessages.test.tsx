// @vitest-environment jsdom
import type { LocalMessage } from '@hostbridge/shared';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { writeMessage } from '../messageInputTesting';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ANA, ME, msg } from '../../messaging/fixtures';
import { Composer } from './Composer';
import { MessageList } from './MessageList';

afterEach(cleanup);

function list(text: string, senderId = ANA) {
  const m = msg('1', { text, senderId }) as LocalMessage;
  render(
    <MessageList
      messages={[m]}
      myId={ME}
      myName="Me"
      peerName="Ana"
      hasOlder={false}
      callsDisabled={false}
      onLoadOlder={vi.fn()}
      onRetry={vi.fn()}
      onJoin={vi.fn()}
      onCallBack={vi.fn()}
    />,
  );
  return screen.getByTestId('message-text');
}

const NO_CAPTIONS = { codes: [], api: undefined, send: async () => undefined };

describe('emoji-only messages', () => {
  it('shows one emoji biggest, three large, five medium', () => {
    expect(list('😀').className).toContain('text-[2.9rem]');
    cleanup();
    expect(list('😀😀😀', ME).className).toContain('text-[2.15rem]');
    cleanup();
    expect(list('😀😀😀😀😀').className).toContain('text-[1.55rem]');
  });

  it('keeps normal and mixed text at the normal size, text stays selectable', () => {
    expect(list('hello').className).toContain('text-[0.95rem]');
    cleanup();
    const mixed = list('hi 😀');
    expect(mixed.className).toContain('text-[0.95rem]');
    expect(mixed.textContent).toBe('hi 😀');
  });
});

describe('Composer emoji picker', () => {
  it('inserts at the cursor, closes on Escape, and Enter still sends', () => {
    const onSend = vi.fn();
    render(<Composer captions={NO_CAPTIONS} name="Ana" onSend={onSend} />);
    const box = screen.getByLabelText('Message Ana');
    writeMessage(box, 'ab');
    window.getSelection()?.collapse(box.firstChild, 1);
    fireEvent(document, new Event('selectionchange'));
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
    fireEvent.keyDown(screen.getByLabelText('Search emoji'), { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Emoji' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
    fireEvent.click(screen.getByRole('button', { name: 'thumbs up' }));
    expect(box.textContent).toBe('a👍b');
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith('a👍b');
  });

  it('searches emoji by name', () => {
    render(<Composer captions={NO_CAPTIONS} name="Ana" onSend={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Attach' }));
    fireEvent.change(screen.getByLabelText('Search emoji'), { target: { value: 'thumbs' } });
    expect(screen.getByRole('button', { name: 'thumbs up' })).toBeTruthy();
  });
});
