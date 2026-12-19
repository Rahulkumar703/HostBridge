import { formatRoomCode, type RecentRoom } from '@hostbridge/shared';
import { listTime } from './dm';

export interface RecentRoomView {
  code: string;
  /** The code with dashes, as people read it. */
  title: string;
  sub: string;
  ended: boolean;
  /** Ended rooms cannot be reopened (no code revival, ADR-0028). */
  joinable: boolean;
}

export function recentRoomView(r: RecentRoom, now: Date): RecentRoomView {
  const ended = r.state === 'ended';
  return {
    code: r.code,
    title: formatRoomCode(r.code),
    sub: ended ? 'Ended' : `Last joined ${listTime(r.lastJoinedAt, now)}`,
    ended,
    joinable: !ended,
  };
}

/** Newest join first. */
export function sortRecentRooms(list: readonly RecentRoom[]): RecentRoom[] {
  return [...list].sort((a, b) => b.lastJoinedAt.localeCompare(a.lastJoinedAt));
}

export function removeRecentRoom(list: readonly RecentRoom[], code: string): RecentRoom[] {
  return list.filter((r) => r.code !== code);
}
