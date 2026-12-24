import { describe, expect, it } from 'vitest';
import { ROOM_EMPTY_GRACE_SECONDS } from '@hostbridge/shared';
import { expiryAfterJoin } from './room-expiry';

const HOUR = 3_600_000;
const created = new Date('2026-12-01T10:00:00Z');
const at = (hours: number) => new Date(created.getTime() + hours * HOUR);
const hoursOf = (date: Date) => (date.getTime() - created.getTime()) / HOUR;

describe('expiryAfterJoin', () => {
  const fresh = { createdAt: created, expiresAt: at(24), ownerLastJoinedAt: null };

  it('moves the end to 24 hours after the owner joins', () => {
    const next = expiryAfterJoin(fresh, true, at(20));
    expect(hoursOf(next.expiresAt)).toBe(44);
    expect(next.ownerLastJoinedAt).toEqual(at(20));
  });

  it('does not move the end for a guest join', () => {
    const next = expiryAfterJoin(fresh, false, at(20));
    expect(hoursOf(next.expiresAt)).toBe(24);
    expect(next.ownerLastJoinedAt).toBeNull();
  });

  it('never ends a room more than 7 days after it was made', () => {
    const late = { createdAt: created, expiresAt: at(160), ownerLastJoinedAt: at(136) };
    expect(hoursOf(expiryAfterJoin(late, true, at(159)).expiresAt)).toBe(168);
  });

  it('never moves the end earlier', () => {
    // The owner joined at hour 30 (end 54); an owner join cannot shorten that.
    const room = { createdAt: created, expiresAt: at(54), ownerLastJoinedAt: at(30) };
    expect(hoursOf(expiryAfterJoin(room, false, at(31)).expiresAt)).toBe(54);
  });

  it('undoes the empty-room shortening up to the owner’s last join + 24 hours', () => {
    // Owner joined at hour 30, everyone left at hour 40: the room was shortened to hour 42.
    const shrunk = {
      createdAt: created,
      expiresAt: at(40 + ROOM_EMPTY_GRACE_SECONDS / 3600),
      ownerLastJoinedAt: at(30),
    };
    const next = expiryAfterJoin(shrunk, false, at(41));
    expect(hoursOf(next.expiresAt)).toBe(54);
    expect(next.ownerLastJoinedAt).toEqual(at(30));
  });

  it('restores 24 hours from creation for a guest when the owner never joined', () => {
    const shrunk = { createdAt: created, expiresAt: at(5), ownerLastJoinedAt: null };
    expect(hoursOf(expiryAfterJoin(shrunk, false, at(4)).expiresAt)).toBe(24);
  });
});
