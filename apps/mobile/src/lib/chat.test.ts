import { encodeChatMessage } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import { appendCapped, ChatInbox } from './chat';

const who = { identity: 'user:a', name: 'Asha' };

describe('chat inbox', () => {
  it('accepts a valid message and takes the sender from LiveKit', () => {
    const bytes = encodeChatMessage('  hello  ') as Uint8Array;
    const item = new ChatInbox().accept(bytes, who, 1000);
    expect(item).toMatchObject({ text: 'hello', name: 'Asha', mine: false });
  });

  it('drops unknown senders and bad packets', () => {
    const inbox = new ChatInbox();
    const bytes = encodeChatMessage('x') as Uint8Array;
    expect(inbox.accept(bytes, undefined, 1)).toBeNull();
    expect(inbox.accept(new TextEncoder().encode('{"v":2}'), who, 1)).toBeNull();
    expect(inbox.accept(new Uint8Array(3000), who, 1)).toBeNull();
  });

  it('allows 5 messages per 5 seconds per sender', () => {
    const inbox = new ChatInbox();
    const bytes = encodeChatMessage('hi') as Uint8Array;
    const results = Array.from({ length: 7 }, (_, i) => inbox.accept(bytes, who, 1000 + i));
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(inbox.accept(bytes, who, 7000)).not.toBeNull();
  });

  it('keeps at most 200 items', () => {
    const inbox = new ChatInbox();
    let list: ReturnType<typeof inbox.item>[] = [];
    for (let i = 0; i < 250; i++)
      list = appendCapped(list, inbox.item('a', 'A', `${i}`, i, false, 'message'));
    expect(list).toHaveLength(200);
    expect(list[0]?.text).toBe('50');
  });
});
