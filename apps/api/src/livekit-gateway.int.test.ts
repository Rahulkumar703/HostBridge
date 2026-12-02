import { RoomServiceClient } from 'livekit-server-sdk';
import { describe, expect, it } from 'vitest';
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
});
