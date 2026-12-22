import { describe, expect, it } from 'vitest';
import {
  applyCallUpdates,
  dropClosedRooms,
  inCallChatTarget,
  memberInitials,
  mergeLiveAndStored,
  roomTitle,
} from './messaging-room';
import type { AnyConversation, DmMessage } from './messaging';

const base = {
  originConversationId: 'c1',
  senderIsOriginMember: true,
  accountParticipantCount: 2,
  thirdJoined: false,
  hasRoomChat: false,
};
describe('inCallChatTarget', () => {
  it('routes by the table', () => {
    expect(inCallChatTarget(base)).toBe('origin-direct');
    expect(inCallChatTarget({ ...base, thirdJoined: true })).toBe('room-chat');
    expect(inCallChatTarget({ ...base, hasRoomChat: true })).toBe('room-chat');
    expect(inCallChatTarget({ ...base, originConversationId: null })).toBe('room-chat');
    expect(inCallChatTarget({ ...base, senderIsOriginMember: false })).toBe('room-chat');
    expect(inCallChatTarget({ ...base, senderIsGuest: true })).toBe('live-only');
  });
});
describe('mergeLiveAndStored', () => {
  it('dedupes by client id', () => {
    const out = mergeLiveAndStored(
      [{ clientId: 'a' }, { clientId: 'b' }, { clientId: null }],
      [{ clientId: 'a' }],
    );
    expect(out).toHaveLength(3);
  });
});
const msg = (id: string) => ({ id }) as DmMessage;
describe('applyCallUpdates', () => {
  it('replaces call on matching ids', () => {
    const call = { answeredAt: 'x', endedAt: null, durationSeconds: null };
    const out = applyCallUpdates([msg('1'), msg('2')], [{ messageId: '2', call }]);
    expect(out[1]?.call).toEqual(call);
    expect(out[0]?.call).toBeUndefined();
  });
});
describe('dropClosedRooms', () => {
  it('keeps direct and open rooms', () => {
    const list = [
      { kind: 'direct', id: 'd' },
      { kind: 'room', id: 'r1' },
      { kind: 'room', id: 'r2' },
    ] as unknown as AnyConversation[];
    expect(dropClosedRooms(list, ['r1']).map((c) => c.id)).toEqual(['d', 'r1']);
  });
});
describe('labels', () => {
  it('formats room titles and initials', () => {
    expect(roomTitle({ code: 'ABCDEFGHJK', memberCount: 4 })).toBe(
      'Room ABCDE-FGHJK \u00b7 4 people',
    );
    expect(roomTitle({ code: 'ABCDEFGHJK', memberCount: 1 })).toBe(
      'Room ABCDE-FGHJK \u00b7 1 person',
    );
    expect(memberInitials('Rahul Kumar')).toBe('RK');
    expect(memberInitials('rahul')).toBe('R');
    expect(memberInitials('  ')).toBe('?');
  });
});
