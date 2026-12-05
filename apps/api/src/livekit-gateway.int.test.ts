import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { describe, expect, it, vi } from 'vitest';
import { generateRoomCode, ROOM_MAX_PARTICIPANTS } from '@hostbridge/shared';
import { loadConfig } from './config';
import { createLiveKitGateway } from './livekit-gateway';

// Talks to the real LiveKit server from `pnpm services:up` (needs the keys in .env.local).
const config = loadConfig(process.env);
const gateway = createLiveKitGateway(config);
const client = new RoomServiceClient(
  config.livekit.url.replace(/^ws/, 'http'),
  config.livekit.apiKey,
  config.livekit.apiSecret,
);

describe('LiveKit gateway (real server)', () => {
  it('creates a room with the participant limit, and creating twice is harmless', async () => {
    const code = generateRoomCode();
    await gateway.createRoom(code);
    await gateway.createRoom(code);
    const rooms = await client.listRooms([code]);
    expect(rooms).toHaveLength(1);
    expect(rooms[0]?.maxParticipants).toBe(ROOM_MAX_PARTICIPANTS);
    await gateway.deleteRoom(code);
    expect(await client.listRooms([code])).toHaveLength(0);
  });

  it('treats missing rooms and people as already gone', async () => {
    const code = generateRoomCode();
    expect(await gateway.listParticipants(code)).toEqual([]);
    await expect(
      gateway.removeParticipant(code, 'guest:00000000-0000-0000-0000-000000000000'),
    ).resolves.toBeUndefined();
    await expect(gateway.deleteRoom(code)).resolves.toBeUndefined();
  });

  it('reads share state and changes permissions without failing on missing rooms or people', async () => {
    const code = generateRoomCode();
    expect(await gateway.listShareStates(code)).toEqual([]);
    await expect(
      gateway.setScreenSharePermission(code, 'guest:nobody', false),
    ).resolves.toBeUndefined();
    await gateway.createRoom(code);
    expect(await gateway.listShareStates(code)).toEqual([]);
    await gateway.deleteRoom(code);
  });

  it('stores and reads room metadata, and treats a missing room as empty', async () => {
    const code = generateRoomCode();
    expect(await gateway.getRoomMetadata(code)).toBe('');
    await gateway.createRoom(code);
    expect(await gateway.getRoomMetadata(code)).toBe('');
    await gateway.setRoomMetadata(code, '{"startedBy":"A","startedAt":1}');
    expect(await gateway.getRoomMetadata(code)).toBe('{"startedBy":"A","startedAt":1}');
    await gateway.deleteRoom(code);
  });

  it('changes data publishing of a person who is in the room and keeps the share sources', async () => {
    const code = generateRoomCode();
    await gateway.createRoom(code);
    const identity = 'guest:00000000-0000-0000-0000-0000000000aa';
    const token = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, { identity });
    token.addGrant({
      roomJoin: true,
      room: code,
      canPublishData: true,
      canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA, TrackSource.SCREEN_SHARE],
    });
    // A bare signal connection is enough for the server to list the person.
    const socket = new WebSocket(
      `${config.livekit.url}/rtc?access_token=${await token.toJwt()}&auto_subscribe=0&protocol=15&sdk=js&version=2.0.0`,
    );
    try {
      await vi.waitFor(async () => {
        expect((await gateway.listParticipants(code)).map((p) => p.identity)).toContain(identity);
      });
      await gateway.setDataPublishPermission(code, identity, false);
      let permission = (await client.getParticipant(code, identity)).permission;
      expect(permission?.canPublishData).toBe(false);
      expect(permission?.canPublishSources).toContain(TrackSource.SCREEN_SHARE);
      // A share permission change must not bring data publishing back.
      await gateway.setScreenSharePermission(code, identity, false);
      permission = (await client.getParticipant(code, identity)).permission;
      expect(permission?.canPublishData).toBe(false);
      expect(permission?.canPublishSources).not.toContain(TrackSource.SCREEN_SHARE);
      await gateway.setDataPublishPermission(code, identity, true);
      permission = (await client.getParticipant(code, identity)).permission;
      expect(permission?.canPublishData).toBe(true);
    } finally {
      socket.close();
      await gateway.deleteRoom(code);
    }
  });
});
