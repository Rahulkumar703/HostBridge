import {
  CHAT_TOPIC,
  decodeChatPacket,
  encodeChatMessage,
  encodeChatMessageV2,
} from '@hostbridge/shared';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/apiClient';
import { CallSession } from './callSession';
import type { ParticipantView, RoomLike } from './types';

const base = {
  apiUrl: 'http://127.0.0.1:8787',
  livekitUrl: 'ws://127.0.0.1:7880',
  code: 'ABCDEFGHJK',
  displayName: 'Rahul',
  startCamera: false,
};
const TOKEN = { token: 'jwt', url: 'ws://127.0.0.1:7880' };
const CID = '77777777-7777-4777-8777-777777777777';

const person = (id: string, isLocal = false): ParticipantView => ({
  id,
  name: id,
  isLocal,
  videoTrack: null,
  audioTrack: null,
  shareAvailable: false,
  shareTrack: null,
  shareAudioTrack: null,
});

function fakeRoom() {
  const sent: Array<{ topic: string; bytes: Uint8Array }> = [];
  const data = new Set<Parameters<RoomLike['onData']>[0]>();
  const off = () => () => undefined;
  const room = {
    connect: async () => undefined,
    disconnect: async () => undefined,
    setMicrophoneEnabled: async () => undefined,
    setCameraEnabled: async () => undefined,
    switchDevice: async () => undefined,
    setVideoResolution: async () => undefined,
    setShareSubscribed: () => undefined,
    onShareEnded: off,
    onChange: off,
    onStatus: off,
    onDeviceEnded: off,
    onPresence: off,
    onMetadata: off,
    metadata: () => '',
    joinTimes: () => [1000],
    joiners: () => [{ name: 'me', joinedAt: 1000 }],
    snapshotParticipants: () => [person('user:me', true)],
    localMedia: () => ({
      micEnabled: false,
      micAllowed: true,
      cameraEnabled: false,
      cameraAllowed: true,
    }),
    sendData: async (topic: string, bytes: Uint8Array) => {
      sent.push({ topic, bytes });
    },
    onData: (l: Parameters<RoomLike['onData']>[0]) => {
      data.add(l);
      return () => data.delete(l);
    },
  };
  return { room: room as unknown as RoomLike, sent, data };
}

type Store = NonNullable<ConstructorParameters<typeof CallSession>[0]['storeRoomMessage']>;

function setup(storeRoomMessage?: Store) {
  const fake = fakeRoom();
  const session = new CallSession({
    createRoom: () => fake.room,
    fetchToken: async () => TOKEN,
    storeRetryDelaysMs: [0, 0],
    ...(storeRoomMessage ? { storeRoomMessage } : {}),
  });
  return { ...fake, session };
}

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

describe('in-call chat saving (ADR-0028)', () => {
  it('a signed-in send goes live as a v2 packet and is saved with the same client id', async () => {
    const store = vi.fn<Store>(async () => ({}));
    const { session, sent } = setup(store);
    await session.join({ ...base, accessToken: 'at' });
    await session.chat.send('hello');
    await settle();
    const packet = decodeChatPacket(sent[0]?.bytes as Uint8Array);
    expect(sent[0]?.topic).toBe(CHAT_TOPIC);
    expect(packet?.cid).toMatch(/^[0-9a-f-]{36}$/);
    expect(store).toHaveBeenCalledWith({
      accessToken: 'at',
      code: 'ABCDEFGHJK',
      text: 'hello',
      clientId: packet?.cid,
    });
    expect(session.chat.getSnapshot().saving).toBe(true);
  });

  it('a guest send is live only and shows the guest state', async () => {
    const store = vi.fn<Store>(async () => ({}));
    const { session, sent } = setup(store);
    await session.join(base);
    await session.chat.send('hello');
    await settle();
    expect(sent).toHaveLength(1);
    expect(store).not.toHaveBeenCalled();
    expect(session.chat.getSnapshot().saving).toBe(false);
  });

  it('retries a network failure with the same client id', async () => {
    const store = vi.fn().mockRejectedValueOnce(new ApiError(0, null)).mockResolvedValueOnce({});
    const { session } = setup(store);
    await session.join({ ...base, accessToken: 'at' });
    await session.chat.send('hi');
    await settle();
    expect(store).toHaveBeenCalledTimes(2);
    expect(store.mock.calls[0]?.[0].clientId).toBe(store.mock.calls[1]?.[0].clientId);
    expect(session.chat.getSnapshot().note).toBeUndefined();
  });

  it('says so in friendly words for 403 and 429, without retrying', async () => {
    const store = vi.fn<Store>().mockRejectedValue(new ApiError(429, null));
    const { session } = setup(store);
    await session.join({ ...base, accessToken: 'at' });
    await session.chat.send('hi');
    await settle();
    expect(store).toHaveBeenCalledTimes(1);
    expect(session.chat.getSnapshot().note).toMatch(/too fast/);
    store.mockRejectedValue(new ApiError(403, null));
    await session.chat.send('again');
    await settle();
    expect(session.chat.getSnapshot().note).toMatch(/chat is closed/);
  });

  it('accepts v1 and v2 packets and shows a stored copy only once', async () => {
    const { session, data } = setup();
    await session.join({ ...base, accessToken: 'at' });
    const from = { id: 'user:ann', name: 'Ann' };
    for (const l of data) l(CHAT_TOPIC, encodeChatMessage('old') as Uint8Array, from);
    for (const l of data) l(CHAT_TOPIC, encodeChatMessageV2('new', CID) as Uint8Array, from);
    for (const l of data) l(CHAT_TOPIC, encodeChatMessageV2('new', CID) as Uint8Array, from);
    session.chat.addStored?.([
      {
        clientId: CID,
        senderId: 'user:ann',
        senderName: 'Ann',
        isLocal: false,
        text: 'new',
        at: 5,
      },
      {
        clientId: '88888888-8888-4888-8888-888888888888',
        senderId: 'user:bob',
        senderName: 'Bob',
        isLocal: false,
        text: 'missed live',
        at: 6,
      },
    ]);
    const texts = session.chat
      .getSnapshot()
      .items.flatMap((i) => (i.kind === 'message' ? [i.text] : []));
    expect(texts).toEqual(['old', 'new', 'missed live']);
  });
});
