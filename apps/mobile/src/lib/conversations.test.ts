import type { AnyConversation, DmMessage } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import {
  applyCallUpdatesToConversations,
  conversationTitle,
  filterAnyConversations,
  mergeAnyConversations,
  openConversations,
  senderName,
  totalUnreadAny,
} from './conversations';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const C1 = '33333333-3333-4333-8333-333333333333';
const C2 = '44444444-4444-4444-8444-444444444444';

const direct = (id: string, last: string | null, unread = 0): AnyConversation => ({
  kind: 'direct',
  id,
  peer: { id: U2, displayName: 'Ana' },
  lastMessage: null,
  unread,
  createdAt: '2026-01-01T00:00:00.000Z',
  lastMessageAt: last,
});
const room = (id: string, closed = false, unread = 0): AnyConversation => ({
  kind: 'room',
  id,
  code: 'ABCDEFGHJK',
  title: '',
  memberCount: 2,
  members: [
    { id: U1, displayName: 'Ben Cole' },
    { id: U2, displayName: 'Ana' },
  ],
  ownerId: U1,
  lastMessage: null,
  unread,
  createdAt: '2026-01-02T00:00:00.000Z',
  lastMessageAt: null,
  closed,
});

describe('any conversation helpers', () => {
  it('merges direct and room chats, newest first', () => {
    const merged = mergeAnyConversations([direct(C1, '2026-03-01T00:00:00.000Z')], [room(C2)]);
    expect(merged.map((c) => c.id)).toEqual([C1, C2]);
    expect(totalUnreadAny([direct(C1, null, 2), room(C2, false, 3)])).toBe(5);
  });
  it('hides closed rooms', () => {
    expect(openConversations([room(C1, true), room(C2)]).map((c) => c.id)).toEqual([C2]);
  });
  it('titles and sender names', () => {
    expect(conversationTitle(room(C1))).toBe('Room ABCDE-FGHJK \u00b7 2 people');
    expect(conversationTitle(direct(C2, null))).toBe('Ana');
    expect(senderName(room(C1), U1)).toBe('Ben Cole');
    expect(senderName(room(C1), 'x')).toBe('Someone');
  });
  it('filters by room member name', () => {
    expect(filterAnyConversations([room(C1), direct(C2, null)], 'ben').map((c) => c.id)).toEqual([
      C1,
    ]);
  });
  it('puts a call outcome into the last message', () => {
    const last = { id: '5', call: null } as unknown as DmMessage;
    const conv = { ...direct(C1, null), lastMessage: last };
    const call = { answeredAt: 'a', endedAt: 'b', durationSeconds: 3 };
    const [out] = applyCallUpdatesToConversations([conv], [{ messageId: '5', call }]);
    expect(out?.lastMessage?.call).toEqual(call);
  });
});
