import { describe, expect, it } from 'vitest';
import type { AnyConversation, DmMessage } from '@hostbridge/shared';
import { pickIncomingCall, ringingInviteIn } from './incomingCall';

const NOW = Date.parse('2026-01-01T00:01:00Z');
const msg = (over: Partial<DmMessage>): DmMessage => ({
  id: '1',
  conversationId: 'c1',
  senderId: 'peer',
  kind: 'call_invite',
  text: null,
  roomCode: 'ABCDEFGHJK',
  callMedia: 'voice',
  clientId: 'x',
  createdAt: '2026-01-01T00:00:40Z',
  call: null,
  ...over,
});
const conv = {
  id: 'c1',
  kind: 'direct',
  peer: { id: 'peer', displayName: 'Ann' },
  lastMessage: null,
} as unknown as AnyConversation;

describe('pickIncomingCall', () => {
  it('rings for a fresh invite from the other person', () => {
    const r = pickIncomingCall([conv], { c1: [msg({})] }, NOW, 'me', new Set());
    expect(r?.callerName).toBe('Ann');
    expect(r?.endsAt).toBe(Date.parse('2026-01-01T00:01:40Z'));
  });
  it('ignores own, old, answered, handled and text messages', () => {
    const none = (m: DmMessage, h = new Set<string>()) =>
      pickIncomingCall([conv], { c1: [m] }, NOW, 'me', h);
    expect(none(msg({ senderId: 'me' }))).toBeNull();
    expect(none(msg({ createdAt: '2026-01-01T00:00:00Z' }))).toBeNull();
    expect(
      none(msg({ call: { answeredAt: '2026-01-01T00:00:50Z', endedAt: null } as never })),
    ).toBeNull();
    expect(none(msg({}), new Set(['1']))).toBeNull();
    expect(none(msg({ kind: 'text' }))).toBeNull();
  });
  it('finds the ringing invite of one chat', () => {
    expect(ringingInviteIn([msg({})], NOW, 'me')?.id).toBe('1');
    expect(ringingInviteIn(undefined, NOW, 'me')).toBeNull();
  });
});
