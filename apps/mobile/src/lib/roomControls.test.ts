import { describe, expect, it } from 'vitest';
import {
  NO_PERMISSIONS,
  cameToForeground,
  chatNoticeFor,
  endNotice,
  expiryText,
  hostActionMessage,
  isOff,
  isRoomOwner,
  joinShareText,
  patchExtra,
  permissionBody,
  permissionNotices,
  readPermissions,
  roomTileView,
  seedPermissions,
  setAll,
  setOne,
} from './roomControls';

const ID = 'user:11111111-1111-1111-1111-111111111111';
const ID2 = 'guest:22222222-2222-2222-2222-222222222222';

describe('isRoomOwner', () => {
  it('matches the owner identity to my account', () => {
    expect(isRoomOwner(ID, '11111111-1111-1111-1111-111111111111')).toBe(true);
    expect(isRoomOwner(ID, 'other')).toBe(false);
    expect(isRoomOwner(null, 'x')).toBe(false);
    expect(isRoomOwner(ID, null)).toBe(false);
  });
});

describe('permissions', () => {
  it('turns one person off and back on without touching the rest', () => {
    const off = setOne(NO_PERMISSIONS, 'mic', ID, true);
    expect(isOff(off, 'mic', ID)).toBe(true);
    expect(isOff(off, 'cam', ID)).toBe(false);
    expect(setOne(off, 'mic', ID, false).micOff).toEqual([]);
  });
  it('turns everyone off and back on', () => {
    const all = setAll(NO_PERMISSIONS, 'cam', true, [{ identity: ID }, { identity: ID2 }]);
    expect(all.allCamOff).toBe(true);
    expect(all.camOff).toEqual([ID, ID2]);
    const back = setAll(all, 'cam', false, []);
    expect(back.allCamOff).toBe(false);
    expect(back.camOff).toEqual([]);
  });
  it('seeds from live grants', () => {
    const p = seedPermissions([
      { identity: ID, canMicrophone: false, canCamera: true },
      { identity: ID2, canMicrophone: false, canCamera: false },
    ]);
    expect(p.allMicOff).toBe(true);
    expect(p.allCamOff).toBe(false);
    expect(p.camOff).toEqual([ID2]);
    expect(seedPermissions([]).allMicOff).toBe(false);
  });
  it('builds request bodies', () => {
    expect(permissionBody(false)).toEqual({ allowed: false });
    expect(permissionBody(true, ID)).toEqual({ identity: ID, allowed: true });
  });
});

describe('what the owner changed for me', () => {
  it('reads grants (numbers: camera 1, microphone 2)', () => {
    expect(readPermissions([1, 2, 3])).toEqual({ canMicrophone: true, canCamera: true });
    expect(readPermissions([1])).toEqual({ canMicrophone: false, canCamera: true });
    expect(readPermissions(undefined)).toEqual({ canMicrophone: true, canCamera: true });
    expect(readPermissions([1, 2], false).canCamera).toBe(false);
  });
  it('words the changes like the desktop', () => {
    const on = { canMicrophone: true, canCamera: true };
    expect(permissionNotices(on, { ...on, canMicrophone: false })).toEqual([
      'The owner turned off your microphone.',
    ]);
    expect(permissionNotices({ ...on, canCamera: false }, on)).toEqual([
      'The owner allowed your camera.',
    ]);
    expect(permissionNotices(on, on)).toEqual([]);
  });
  it('tells about the chat lock and the end of the call', () => {
    expect(chatNoticeFor(false, true)).toBe('The owner closed the chat.');
    expect(chatNoticeFor(true, false)).toBe('The owner reopened the chat.');
    expect(chatNoticeFor(true, true)).toBeNull();
    expect(endNotice('removed')).toContain('removed you');
    expect(endNotice('room-ended')).toContain('ended');
    expect(endNotice('other')).toBeNull();
  });
});

describe('room tile', () => {
  const now = new Date('2026-12-20T10:00:00Z');
  it('shows time left', () => {
    expect(expiryText('2026-12-20T13:20:00Z', now)).toBe('Expires in 3h 20m');
    expect(expiryText('2026-12-20T12:00:00Z', now)).toBe('Expires in 2h');
    expect(expiryText('2026-12-20T10:12:00Z', now)).toBe('Expires in 12m');
    expect(expiryText('2026-12-20T09:00:00Z', now)).toBe('Expired');
    expect(expiryText('nope', now)).toBe('Expired');
  });
  it('builds the view with and without the extra data', () => {
    const room = { code: 'ABCDEFGHJK', expiresAt: '2026-12-20T12:00:00Z', createdAt: '' };
    const bare = roomTileView(room, undefined, now);
    expect(bare.people).toBe('');
    expect(bare.locked).toBe(false);
    const full = roomTileView(room, { locked: true, chatClosed: false, count: 2 }, now);
    expect(full.people).toBe('2 people in the call');
    expect(full.locked).toBe(true);
    expect(patchExtra(undefined, { locked: true })).toEqual({
      locked: true,
      chatClosed: false,
      count: 0,
    });
  });
  it('shares the code and the link', () => {
    expect(joinShareText('ABCDEFGHJK')).toContain('hostbridge://join/');
  });
});

describe('cameToForeground', () => {
  it('is true only when the app becomes active again', () => {
    expect(cameToForeground('background', 'active')).toBe(true);
    expect(cameToForeground('inactive', 'active')).toBe(true);
    expect(cameToForeground('active', 'active')).toBe(false);
    expect(cameToForeground('active', 'background')).toBe(false);
  });
});

describe('hostActionMessage', () => {
  it('has a plain sentence per status', () => {
    expect(hostActionMessage(0)).toContain('Could not reach the service');
    expect(hostActionMessage(404)).toContain('host of a live room');
    expect(hostActionMessage(400)).toBe('That change is not allowed.');
    expect(hostActionMessage(429)).toContain('Too many');
    expect(hostActionMessage(500)).toContain('Try again');
  });
});
