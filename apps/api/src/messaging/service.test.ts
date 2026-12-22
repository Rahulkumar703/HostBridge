import { describe, expect, it } from 'vitest';
import { capUnread, escapeLike, orderPair, toDmMessage } from './service';
import { retentionDays } from './retention';

describe('messaging helpers', () => {
  it('orders a pair the same way from both sides', () => {
    const a = '00000000-0000-4000-8000-000000000001';
    const b = 'ffffffff-0000-4000-8000-000000000002';
    expect(orderPair(a, b)).toEqual([a, b]);
    expect(orderPair(b, a)).toEqual([a, b]);
  });

  it('caps the unread count at 99', () => {
    expect(capUnread(0)).toBe(0);
    expect(capUnread(98)).toBe(98);
    expect(capUnread(99)).toBe(99);
    expect(capUnread(5000)).toBe(99);
    expect(capUnread(-3)).toBe(0);
  });

  it('escapes LIKE wildcards', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
    expect(escapeLike('plain')).toBe('plain');
  });

  it('reads the retention setting with a safe default', () => {
    expect(retentionDays({})).toBe(365);
    expect(retentionDays({ DM_RETENTION_DAYS: '30' })).toBe(30);
    expect(retentionDays({ DM_RETENTION_DAYS: 'abc' })).toBe(365);
    expect(retentionDays({ DM_RETENTION_DAYS: '0' })).toBe(365);
    expect(retentionDays({ DM_RETENTION_DAYS: '99999' })).toBe(365);
  });

  it('shows a deleted row as a tombstone without its content', () => {
    const row = {
      id: 5n,
      conversationId: '00000000-0000-4000-8000-000000000001',
      senderId: '00000000-0000-4000-8000-000000000002',
      kind: 'subtitle',
      body: null,
      roomCode: null,
      callMedia: null,
      subtitle: null,
      clientId: '00000000-0000-4000-8000-000000000003',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      deletedAt: new Date('2026-01-02T00:00:00Z'),
      deletedRev: 1n,
    };
    expect(toDmMessage(row)).toMatchObject({
      id: '5',
      kind: 'subtitle',
      text: null,
      subtitle: null,
      deleted: true,
    });
    expect(toDmMessage({ ...row, kind: 'text', body: 'x', deletedAt: null }).deleted).toBe(false);
  });
});
