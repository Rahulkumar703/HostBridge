import { describe, expect, it, vi } from 'vitest';
import {
  SUBTITLE_NOTICE_TOPIC,
  SUBTITLE_TOPIC,
  decodeSubtitlePacket,
  encodeSubtitleNotice,
  encodeSubtitlePacket,
  type SubtitleCard,
} from '@hostbridge/shared';
import { ChatStore, type ChatRoom } from './chatStore';
import type { ParticipantView } from './types';

type DataListener = Parameters<ChatRoom['onData']>[0];

const OWNER = 'user:11111111-1111-1111-1111-111111111111';
const CID = '11111111-1111-4111-8111-111111111111';
const card: SubtitleCard = {
  lines: [{ speaker: 'Ann', source: 'microphone', text: 'hello', atMs: 0 }],
  startedAt: '2026-12-01T10:00:00.000Z',
};

function view(id: string, name: string, isLocal: boolean): ParticipantView {
  return {
    id,
    name,
    isLocal,
    videoTrack: null,
    audioTrack: null,
    shareAvailable: false,
    shareTrack: null,
    shareAudioTrack: null,
  };
}

function setup(meta = '') {
  let data: DataListener | null = null;
  let clock = 100_000;
  const sendData = vi.fn(() => Promise.resolve());
  const room: ChatRoom = {
    sendData,
    onData: (l) => {
      data = l;
      return () => undefined;
    },
    onPresence: () => () => undefined,
    joinTimes: () => [90_000],
    joiners: () => [],
    metadata: () => meta,
    onMetadata: () => () => undefined,
    snapshotParticipants: () => [view('me', 'Me', true)],
  };
  const store = new ChatStore(() => clock);
  store.attach(room);
  const cards = () => store.getSnapshot().items.filter((i) => i.kind === 'subtitle-card');
  return {
    store,
    sendData,
    cards,
    advance: (ms: number) => (clock += ms),
    receive: (bytes: Uint8Array | null, id = 'a', name = 'Ann', topic: string = SUBTITLE_TOPIC) =>
      data?.(topic, bytes ?? new Uint8Array([1, 2]), { id, name }),
  };
}

describe('ChatStore subtitle cards', () => {
  it('shows a received card with the sender LiveKit reports', () => {
    const t = setup();
    t.receive(encodeSubtitlePacket(card, CID));
    expect(t.cards()).toEqual([
      expect.objectContaining({ senderId: 'a', senderName: 'Ann', clientId: CID, isLocal: false }),
    ]);
  });

  it('still reads the small "subtitles on" notice on its own topic', () => {
    const t = setup();
    t.receive(encodeSubtitleNotice(true), 'a', 'Ann', SUBTITLE_NOTICE_TOPIC);
    expect(t.cards()).toHaveLength(0);
    expect(t.store.getSnapshot().subtitlesOn).toEqual(['a']);
  });

  it('drops garbage and oversized packets', () => {
    const t = setup();
    t.receive(null);
    t.receive(new Uint8Array(16 * 1024).fill(97));
    expect(t.cards()).toHaveLength(0);
  });

  it('drops cards from non-owners while the owner closed the chat, keeps the owner', () => {
    const meta = JSON.stringify({ chatClosed: true, ownerIdentity: OWNER });
    const t = setup(meta);
    t.receive(encodeSubtitlePacket(card, CID), 'a');
    expect(t.cards()).toHaveLength(0);
    t.receive(encodeSubtitlePacket(card, CID), OWNER, 'Olly');
    expect(t.cards()).toHaveLength(1);
  });

  it('ignores your own echo and duplicates by client id', () => {
    const t = setup();
    t.receive(encodeSubtitlePacket(card, CID), 'me', 'Me');
    expect(t.cards()).toHaveLength(0);
    t.receive(encodeSubtitlePacket(card, CID));
    t.receive(encodeSubtitlePacket(card, CID));
    expect(t.cards()).toHaveLength(1);
  });

  it('rate limits like chat (5 per 5 seconds per sender)', () => {
    const t = setup();
    for (let i = 0; i < 8; i++) {
      t.receive(encodeSubtitlePacket(card, `11111111-1111-4111-8111-11111111111${i}`));
    }
    expect(t.cards()).toHaveLength(5);
  });

  it('merges the stored copy by client id instead of showing it twice', () => {
    const t = setup();
    t.receive(encodeSubtitlePacket(card, CID));
    t.store.addStored([
      {
        clientId: CID,
        senderId: 'user:x',
        senderName: 'Ann',
        isLocal: false,
        text: 'S',
        card,
        at: 1,
      },
    ]);
    expect(t.cards()).toHaveLength(1);
  });

  it('shows a stored-only card (joined later)', () => {
    const t = setup();
    t.store.addStored([
      {
        clientId: CID,
        senderId: 'user:x',
        senderName: 'Ann',
        isLocal: false,
        text: 'S',
        card,
        at: 1,
      },
    ]);
    expect(t.cards()).toHaveLength(1);
  });

  it('publishes your card on the subtitle topic and shows it once', async () => {
    const t = setup();
    expect(await t.store.sendSubtitleCard(card, CID)).toBe(true);
    const [topic, bytes] = t.sendData.mock.calls[0] as unknown as [string, Uint8Array];
    expect(topic).toBe(SUBTITLE_TOPIC);
    expect(decodeSubtitlePacket(bytes)?.cid).toBe(CID);
    expect(t.cards()).toEqual([expect.objectContaining({ isLocal: true, clientId: CID })]);
  });

  it('does not publish when the chat is closed for you or you are not connected', async () => {
    const closed = setup(JSON.stringify({ chatClosed: true, ownerIdentity: OWNER }));
    expect(await closed.store.sendSubtitleCard(card, CID)).toBe(false);
    const idle = new ChatStore();
    expect(await idle.sendSubtitleCard(card, CID)).toBe(false);
  });
});
