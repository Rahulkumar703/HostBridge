import { encodeChatMessage, encodeChatMessageV2 } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import { appendCapped, ChatInbox, mergeCallChat } from './chat';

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

describe('chat v2 and merge', () => {
  const cid = '11111111-1111-4111-8111-111111111111';
  it('accepts v2 packets and keeps the client id', () => {
    const bytes = encodeChatMessageV2('hi', cid) as Uint8Array;
    expect(new ChatInbox().accept(bytes, who, 1)).toMatchObject({ text: 'hi', clientId: cid });
  });
  it('accepts v1 packets without a client id', () => {
    const bytes = encodeChatMessage('hi') as Uint8Array;
    expect(new ChatInbox().accept(bytes, who, 1)?.clientId).toBeNull();
  });
  it('shows a message once when live and stored copies share a client id', () => {
    const inbox = new ChatInbox();
    const live = [
      inbox.item('a', 'A', 'one', 10, false, 'message', cid),
      inbox.item('a', 'A', 'v1 text', 20, false, 'message'),
      inbox.item('', '', 'B joined', 30, false, 'system'),
    ];
    const stored = [
      inbox.item('a', 'A', 'one', 11, false, 'message', cid),
      inbox.item('b', 'B', 'two', 25, false, 'message', '22222222-2222-4222-8222-222222222222'),
    ];
    const merged = mergeCallChat(live, stored);
    expect(merged.map((m) => m.text)).toEqual(['one', 'v1 text', 'two', 'B joined']);
    expect(merged[0]?.at).toBe(11); // stored copy wins
  });
});
