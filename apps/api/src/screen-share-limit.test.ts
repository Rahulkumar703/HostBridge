import { describe, expect, it } from 'vitest';
import { ROOM_MAX_SHARERS } from '@hostbridge/shared';
import { createLogger } from './logger';
import { enforceShareLimit } from './screen-share-limit';
import { FakeLiveKit, testDeps } from './test-support';

const room = { id: 'room-1', code: 'abcd-efgh' };

function setup(people: number) {
  const livekit = new FakeLiveKit();
  for (let i = 0; i < people; i++) livekit.join(room.code, `p${i}`);
  const deps = { db: testDeps().db, logger: createLogger('silent'), livekit };
  return { livekit, deps };
}

describe('enforceShareLimit', () => {
  it('does nothing below the limit', async () => {
    const { livekit, deps } = setup(3);
    livekit.startShare(room.code, 'p0');
    await enforceShareLimit(deps, room, 'p0');
    expect(livekit.permissionChanges).toEqual([]);
  });

  it('keeps the limit at three', () => {
    expect(ROOM_MAX_SHARERS).toBe(3);
  });

  it('revokes only the newcomer above the limit', async () => {
    const { livekit, deps } = setup(4);
    for (let i = 0; i < 4; i++) livekit.startShare(room.code, `p${i}`);
    await enforceShareLimit(deps, room, 'p2');
    expect(livekit.permissionChanges).toEqual([
      { code: room.code, identity: 'p2', allowed: false },
    ]);
    expect(livekit.sharing.size).toBe(3);
  });

  it('restores everyone once a slot is free', async () => {
    const { livekit, deps } = setup(5);
    for (let i = 0; i < 3; i++) livekit.startShare(room.code, `p${i}`);
    await enforceShareLimit(deps, room, 'p2');
    expect(livekit.noShare.size).toBe(2);
    livekit.stopShare(room.code, 'p1');
    await enforceShareLimit(deps, room, 'p1');
    expect(livekit.noShare.size).toBe(0);
  });
});
