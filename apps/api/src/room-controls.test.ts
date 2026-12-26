import { describe, expect, it, vi } from 'vitest';
import type { Database } from './db/client';
import { FakeLiveKit } from './test-support';

// The lock needs Postgres; here it only runs the callback.
vi.mock('./screen-share-limit', () => ({
  withPermissionsLock: (_db: unknown, _code: string, run: () => Promise<void>) => run(),
}));

// Saving needs Postgres too: covered by routes/rooms.int.test.ts.
vi.mock('./media-rights', () => ({ saveMediaRight: vi.fn(), readMediaRights: vi.fn() }));

const { applyCamera, applyMicrophone } = await import('./room-controls');

const OWNER = '11111111-1111-1111-1111-111111111111';
const ownerId = `user:${OWNER}`;
const guestA = 'guest:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const guestB = 'guest:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const room = { id: 'room-1', code: 'ABCD-EFGH', ownerId: OWNER };

function setup() {
  const livekit = new FakeLiveKit();
  for (const id of [ownerId, guestA, guestB]) livekit.join(room.code, id);
  return livekit;
}

describe('owner microphone and camera controls', () => {
  it('blocks and allows microphones for everyone but the owner', async () => {
    const livekit = setup();
    const deps = { db: {} as Database, livekit };
    await applyMicrophone(deps, room, undefined, false);
    expect(livekit.noMic.has(`${room.code}/${guestA}`)).toBe(true);
    expect(livekit.noMic.has(`${room.code}/${ownerId}`)).toBe(false);
    await applyMicrophone(deps, room, guestA, true);
    expect(livekit.noMic.has(`${room.code}/${guestA}`)).toBe(false);
    expect(livekit.noMic.has(`${room.code}/${guestB}`)).toBe(true);
  });

  it('never targets the owner when asked by identity', async () => {
    const livekit = setup();
    await applyMicrophone({ db: {} as Database, livekit }, room, ownerId, false);
    expect(livekit.noMic.size).toBe(0);
  });

  it('blocks and allows cameras for everyone but the owner', async () => {
    const livekit = setup();
    const deps = { db: {} as Database, livekit };
    await applyCamera(deps, room, undefined, false);
    expect(livekit.noCamera.has(`${room.code}/${guestA}`)).toBe(true);
    expect(livekit.noCamera.has(`${room.code}/${ownerId}`)).toBe(false);
    await applyCamera(deps, room, guestA, true);
    expect(livekit.noCamera.has(`${room.code}/${guestA}`)).toBe(false);
    expect(livekit.noCamera.has(`${room.code}/${guestB}`)).toBe(true);
  });
});
