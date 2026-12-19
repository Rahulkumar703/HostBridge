import type { RecentRoom } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import { recentRoomView, removeRecentRoom, sortRecentRooms } from './recentRooms';

const room = (code: string, at: string, state: 'open' | 'ended'): RecentRoom => ({
  code,
  lastJoinedAt: at,
  state,
  expiresAt: '2027-01-01T00:00:00.000Z',
});
const now = new Date('2026-12-19T12:00:00.000Z');

describe('recent rooms', () => {
  it('shows the code with dashes; open rooms can be joined', () => {
    const v = recentRoomView(room('RERWSNVQ5B', '2026-12-19T11:00:00.000Z', 'open'), now);
    expect(v).toMatchObject({ title: 'RER-WSNV-Q5B', ended: false, joinable: true });
    expect(v.sub).toMatch(/^Last joined /);
  });
  it('greys out ended rooms and does not let them be joined', () => {
    const v = recentRoomView(room('RERWSNVQ5B', '2026-12-18T11:00:00.000Z', 'ended'), now);
    expect(v).toMatchObject({ sub: 'Ended', ended: true, joinable: false });
  });
  it('sorts newest first and removes by code', () => {
    const a = room('AAAAAAAAAA', '2026-12-18T00:00:00.000Z', 'open');
    const b = room('BBBBBBBBBB', '2026-12-19T00:00:00.000Z', 'open');
    expect(sortRecentRooms([a, b]).map((r) => r.code)).toEqual(['BBBBBBBBBB', 'AAAAAAAAAA']);
    expect(removeRecentRoom([a, b], 'AAAAAAAAAA')).toEqual([b]);
  });
});
