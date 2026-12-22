import type { DmMessage } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import { callCardView, elapsedSeconds } from './callCard';

const T0 = Date.parse('2026-12-19T10:00:00.000Z');
function call(over: Partial<DmMessage> = {}): DmMessage {
  return {
    id: '1',
    conversationId: '33333333-3333-4333-8333-333333333333',
    senderId: '11111111-1111-4111-8111-111111111111',
    kind: 'call_invite',
    text: null,
    roomCode: 'ABCDEFGHJK',
    callMedia: 'voice',
    clientId: '00000000-0000-4000-8000-000000000001',
    createdAt: new Date(T0).toISOString(),
    ...over,
  };
}

describe('call card view', () => {
  it('rings for a minute, then is missed', () => {
    expect(callCardView(call(), '4:32 PM', T0 + 10_000)).toMatchObject({
      state: 'ringing',
      title: 'Voice call',
    });
    expect(callCardView(call({ callMedia: 'video' }), '4:32 PM', T0 + 90_000)).toMatchObject({
      state: 'missed',
      title: 'Missed video call',
      subtitle: '4:32 PM',
    });
  });
  it('shows the duration once an answered call ended', () => {
    const m = call({
      call: {
        answeredAt: new Date(T0 + 5000).toISOString(),
        endedAt: new Date(T0 + 730_000).toISOString(),
        durationSeconds: 725,
      },
    });
    expect(callCardView(m, '4:32 PM', T0 + 900_000)).toMatchObject({
      state: 'ended',
      title: 'Voice call',
      subtitle: '4:32 PM \u00b7 12 min 5 s',
      ongoingSince: null,
    });
  });
  it('shows "In call" with a start time for an ongoing call', () => {
    const answered = new Date(T0 + 5000).toISOString();
    const m = call({ call: { answeredAt: answered, endedAt: null, durationSeconds: null } });
    const v = callCardView(m, '4:32 PM', T0 + 600_000);
    expect(v).toMatchObject({ state: 'ongoing', title: 'In call', ongoingSince: T0 + 5000 });
    expect(elapsedSeconds(v.ongoingSince ?? 0, T0 + 65_000)).toBe(60);
    expect(elapsedSeconds(T0 + 10, T0)).toBe(0);
  });
});
