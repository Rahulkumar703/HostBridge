import type { Conversation, DmMessage } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import {
  buildRows,
  callInviteState,
  compareIds,
  confirmMessage,
  lastIncomingId,
  markFailed,
  maxMessageId,
  mergeConversations,
  mergeMessages,
  newClientId,
  nextPollDelay,
  pendingMessage,
  searchQuery,
  totalUnread,
  unreadLabel,
} from './dm';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const CONV = '33333333-3333-4333-8333-333333333333';

function msg(id: string, at: string, over: Partial<DmMessage> = {}): DmMessage {
  return {
    id,
    conversationId: CONV,
    senderId: U1,
    kind: 'text',
    text: `m${id}`,
    roomCode: null,
    callMedia: null,
    clientId: `00000000-0000-4000-8000-${id.padStart(12, '0')}`,
    createdAt: at,
    ...over,
  };
}

function conv(id: string, last: string | null, unread = 0): Conversation {
  return {
    id,
    peer: { id: U2, displayName: 'Ana' },
    lastMessage: null,
    unread,
    createdAt: '2026-01-01T00:00:00.000Z',
    lastMessageAt: last,
  };
}

describe('ids', () => {
  it('compares decimal strings by size then text', () => {
    expect(compareIds('9', '10')).toBeLessThan(0);
    expect(compareIds('120', '120')).toBe(0);
    expect(compareIds('300', '299')).toBeGreaterThan(0);
  });
  it('finds the highest real id and ignores pending ones', () => {
    const p = pendingMessage(CONV, U1, 'hi');
    expect(
      maxMessageId([p, msg('9', '2026-01-01T00:00:00Z'), msg('10', '2026-01-01T00:00:01Z')]),
    ).toBe('10');
    expect(maxMessageId([p])).toBe('0');
  });
  it('makes valid unique client ids', () => {
    const a = newClientId();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newClientId()).not.toBe(a);
  });
});

describe('mergeMessages', () => {
  it('dedupes by id and sorts newest first', () => {
    const a = msg('1', '2026-01-01T00:00:00Z');
    const b = msg('2', '2026-01-01T00:00:01Z');
    const merged = mergeMessages([a], [b, a]);
    expect(merged.map((m) => m.id)).toEqual(['2', '1']);
  });
  it('replaces a pending message by its confirmed copy (same clientId)', () => {
    const p = pendingMessage(CONV, U1, 'hello');
    const sent = msg('5', '2026-01-01T00:00:00Z', { clientId: p.clientId, text: 'hello' });
    const merged = confirmMessage([p], sent);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.id).toBe('5');
    expect(merged[0]?.status).toBeUndefined();
  });
  it('keeps pending and failed messages on top', () => {
    const p = markFailed([pendingMessage(CONV, U1, 'x')], pendingMessage(CONV, U1, 'x').clientId);
    const other = pendingMessage(CONV, U1, 'y');
    const merged = mergeMessages([other, msg('1', '2026-01-01T00:00:00Z')], []);
    expect(merged[0]?.status).toBe('sending');
    expect(p).toHaveLength(1);
  });
  it('marks only the matching pending message as failed', () => {
    const p = pendingMessage(CONV, U1, 'x');
    const q = pendingMessage(CONV, U1, 'y');
    const out = markFailed([p, q], p.clientId);
    expect(out[0]?.status).toBe('failed');
    expect(out[1]?.status).toBe('sending');
  });
});

describe('conversations and unread', () => {
  it('replaces by id and orders by latest activity', () => {
    const list = mergeConversations(
      [conv('a', '2026-01-02T00:00:00Z'), conv('b', '2026-01-01T00:00:00Z')],
      [conv('b', '2026-01-03T00:00:00Z', 2)],
    );
    expect(list.map((c) => c.id)).toEqual(['b', 'a']);
    expect(totalUnread(list)).toBe(2);
  });
  it('caps the badge label', () => {
    expect(unreadLabel(0)).toBe('');
    expect(unreadLabel(7)).toBe('7');
    expect(unreadLabel(99)).toBe('99+');
  });
  it('finds the newest incoming message to mark as read', () => {
    const mine = msg('3', '2026-01-01T00:00:02Z', { senderId: U1 });
    const theirs = msg('2', '2026-01-01T00:00:01Z', { senderId: U2 });
    expect(lastIncomingId([mine, theirs], U1)).toBe('2');
    expect(lastIncomingId([mine], U1)).toBeNull();
  });
});

describe('call invites', () => {
  const invite = msg('1', '2026-01-01T00:00:00.000Z', { kind: 'call_invite', text: null });
  const t0 = Date.parse(invite.createdAt);
  it('rings for 60 seconds, then shows missed', () => {
    expect(callInviteState(invite, t0 + 59_000)).toBe('ringing');
    expect(callInviteState(invite, t0 + 60_000)).toBe('missed');
  });
});

describe('date separators', () => {
  it('puts a label after the oldest message of each day (inverted list)', () => {
    const now = new Date(2026, 5, 10, 12);
    const m3 = msg('3', new Date(2026, 5, 10, 9).toISOString());
    const m2 = msg('2', new Date(2026, 5, 9, 20).toISOString());
    const m1 = msg('1', new Date(2026, 5, 9, 8).toISOString());
    const rows = buildRows([m3, m2, m1], now);
    expect(rows.map((r) => (r.type === 'date' ? r.label : r.message.id))).toEqual([
      '3',
      'Today',
      '2',
      '1',
      'Yesterday',
    ]);
  });
});

describe('polling and search rules', () => {
  it('backs off on errors, capped at a minute', () => {
    expect(nextPollDelay(3000, 0)).toBe(3000);
    expect(nextPollDelay(3000, 1)).toBe(6000);
    expect(nextPollDelay(3000, 2)).toBe(12_000);
    expect(nextPollDelay(10_000, 9)).toBe(60_000);
  });
  it('searches only with two or more characters', () => {
    expect(searchQuery(' a ')).toBeNull();
    expect(searchQuery('')).toBeNull();
    expect(searchQuery(' an ')).toBe('an');
  });
});
