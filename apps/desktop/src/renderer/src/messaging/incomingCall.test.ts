import { describe, expect, it } from 'vitest';
import { pickIncomingCall } from './incomingCall';
import { ANA, CONV, ME, conv, msg, roomConv, ROOM_CONV } from './fixtures';

const NOW = Date.parse('2026-12-19T10:00:30.000Z');
const invite = (id: string, over = {}) =>
  msg(id, {
    kind: 'call_invite',
    text: null,
    roomCode: 'ABCDEFGHJK',
    callMedia: 'video',
    createdAt: '2026-12-19T10:00:20.000Z',
    ...over,
  });
const pick = (messages: ReturnType<typeof invite>[], dismissed: string[] = [], now = NOW) =>
  pickIncomingCall({
    conversations: [conv(), roomConv()],
    messages: { [CONV]: messages },
    myId: ME,
    nowMs: now,
    dismissed: new Set(dismissed),
  });

describe('pickIncomingCall', () => {
  it('returns a ringing invitation from the other person', () => {
    expect(pick([invite('8')])).toMatchObject({
      messageId: '8',
      roomCode: 'ABCDEFGHJK',
      media: 'video',
      callerName: 'Ana',
    });
  });
  it('ignores my own, answered, expired and dismissed invitations', () => {
    expect(pick([invite('8', { senderId: ME })])).toBeNull();
    expect(
      pick([
        invite('8', {
          call: { answeredAt: '2026-12-19T10:00:25.000Z', endedAt: null, durationSeconds: null },
        }),
      ]),
    ).toBeNull();
    expect(pick([invite('8')], [], NOW + 60_000)).toBeNull();
    expect(pick([invite('8')], ['8'])).toBeNull();
  });
  it('ignores text messages and room chats', () => {
    expect(pick([msg('8', { senderId: ANA })])).toBeNull();
    expect(
      pickIncomingCall({
        conversations: [roomConv()],
        messages: { [ROOM_CONV]: [invite('8', { conversationId: ROOM_CONV })] },
        myId: ME,
        nowMs: NOW,
        dismissed: new Set(),
      }),
    ).toBeNull();
  });
  it('picks the newest ringing one', () => {
    expect(
      pick([invite('9', { createdAt: '2026-12-19T10:00:25.000Z' }), invite('8')])?.messageId,
    ).toBe('9');
  });
});
