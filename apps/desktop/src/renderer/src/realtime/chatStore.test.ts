import { describe, expect, it, vi } from 'vitest';
import { CHAT_TOPIC, SUBTITLE_NOTICE_TOPIC, encodeChatMessage } from '@hostbridge/shared';
import { CHAT_MAX_ITEMS, ChatStore, type ChatRoom } from './chatStore';
import type { ParticipantView, PresenceEvent } from './types';

type DataListener = Parameters<ChatRoom['onData']>[0];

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

function setup(
  opts: {
    present?: string[];
    times?: number[];
    now?: number;
    meta?: string;
    localId?: string;
  } = {},
) {
  let clock = opts.now ?? 100_000;
  const state = {
    data: null as DataListener | null,
    presence: null as ((e: PresenceEvent) => void) | null,
    times: opts.times ?? [90_000],
    unsubscribed: 0,
    joiners: [] as Array<{ name: string; joinedAt: number }>,
    meta: opts.meta ?? '',
    metaListener: null as ((m: string) => void) | null,
  };
  const room: ChatRoom = {
    sendData: vi.fn(() => Promise.resolve()),
    onData: (l) => {
      state.data = l;
      return () => {
        state.data = null;
        state.unsubscribed += 1;
      };
    },
    onPresence: (l) => {
      state.presence = l;
      return () => {
        state.presence = null;
        state.unsubscribed += 1;
      };
    },
    joinTimes: () => state.times,
    joiners: () => state.joiners,
    metadata: () => state.meta,
    onMetadata: (l) => {
      state.metaListener = l;
      return () => {
        state.metaListener = null;
      };
    },
    snapshotParticipants: () => [
      view(opts.localId ?? 'me', 'Me', true),
      ...(opts.present ?? []).map((n) => view(`id-${n}`, n, false)),
    ],
  };
  const store = new ChatStore(() => clock);
  return {
    store,
    room,
    state,
    advance: (ms: number) => (clock += ms),
    receive: (text: string, id = 'a', name = 'Ann', topic: string | undefined = CHAT_TOPIC) =>
      state.data?.(topic, encodeChatMessage(text) as Uint8Array, { id, name }),
  };
}

describe('ChatStore', () => {
  it('lists people already present without a time, and starts the meeting at the earliest join', () => {
    const { store, room } = setup({ present: ['Ann'], times: [95_000, 90_000] });
    store.attach(room);
    const snap = store.getSnapshot();
    expect(snap.items).toEqual([{ id: expect.any(String), kind: 'present', name: 'Ann' }]);
    expect(snap.meetingStartedAt).toBe(90_000);
  });

  it('keeps the same snapshot until something changes', () => {
    const { store, room } = setup();
    store.attach(room);
    const a = store.getSnapshot();
    store.setOpen(false);
    expect(store.getSnapshot()).toBe(a);
    store.setOpen(true);
    expect(store.getSnapshot()).toBe(a); // nothing unread: no change
  });

  it('records joins and leaves relative to the start, and the start never moves later', () => {
    const { store, room, state } = setup({ times: [90_000] });
    store.attach(room);
    state.times = [95_000]; // the earliest person left
    state.presence?.({ kind: 'joined', id: 'b', name: 'Bob', joinedAt: 96_000 });
    expect(store.getSnapshot().meetingStartedAt).toBe(90_000);
    expect(store.getSnapshot().items.at(-1)).toMatchObject({
      kind: 'joined',
      name: 'Bob',
      at: 96_000,
    });
    state.presence?.({ kind: 'left', id: 'b', name: 'Bob', joinedAt: null });
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ kind: 'left', at: 100_000 });
  });

  it('moves the start earlier when an earlier join becomes known', () => {
    const { store, room, state } = setup({ times: [90_000] });
    store.attach(room);
    state.presence?.({ kind: 'joined', id: 'b', name: 'Bob', joinedAt: 80_000 });
    expect(store.getSnapshot().meetingStartedAt).toBe(80_000);
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ at: 80_000 });
  });

  it('adds received messages with the sender from the event and counts unread while closed', () => {
    const { store, room, receive, advance } = setup();
    store.attach(room);
    advance(5000);
    receive('hi', 'a', 'Ann');
    expect(store.getSnapshot().items.at(-1)).toMatchObject({
      kind: 'message',
      senderId: 'a',
      senderName: 'Ann',
      isLocal: false,
      text: 'hi',
      at: 105_000,
    });
    expect(store.getSnapshot().unread).toBe(1);
    store.setOpen(true);
    expect(store.getSnapshot().unread).toBe(0);
    receive('again', 'a', 'Ann');
    expect(store.getSnapshot().unread).toBe(0);
  });

  it('drops unknown topics, oversized, malformed and impersonating packets', () => {
    const { store, room, state } = setup();
    store.attach(room);
    const sender = { id: 'a', name: 'Ann' };
    const enc = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
    state.data?.('other', encodeChatMessage('x') as Uint8Array, sender);
    state.data?.(undefined, encodeChatMessage('x') as Uint8Array, sender);
    state.data?.(CHAT_TOPIC, new Uint8Array(2049), sender);
    state.data?.(CHAT_TOPIC, enc({ v: 1, text: 'x', name: 'Boss' }), sender);
    state.data?.(CHAT_TOPIC, enc({ v: 1, text: '   ' }), sender);
    expect(store.getSnapshot().items).toEqual([]);
  });

  it('allows 5 messages per sender per 5 seconds and drops the rest', () => {
    const { store, room, receive, advance } = setup();
    store.attach(room);
    for (let i = 0; i < 8; i += 1) receive(`m${i}`, 'a');
    receive('other sender', 'b', 'Bob');
    expect(store.getSnapshot().items).toHaveLength(6);
    advance(5001);
    receive('later', 'a');
    expect(store.getSnapshot().items).toHaveLength(7);
  });

  it('keeps at most 200 items', () => {
    const { store, room, receive, advance } = setup();
    store.attach(room);
    for (let i = 0; i < CHAT_MAX_ITEMS + 20; i += 1) {
      advance(1100);
      receive(`m${i}`);
    }
    const items = store.getSnapshot().items;
    expect(items).toHaveLength(CHAT_MAX_ITEMS);
    expect(items.at(-1)).toMatchObject({ text: `m${CHAT_MAX_ITEMS + 19}` });
  });

  it('adds your own message after the send succeeds, and marks a failed one', async () => {
    const { store, room } = setup();
    store.attach(room);
    await store.send('  hello ');
    expect(room.sendData).toHaveBeenCalledWith(CHAT_TOPIC, expect.any(Uint8Array));
    expect(store.getSnapshot().items.at(-1)).toMatchObject({
      isLocal: true,
      senderId: 'me',
      text: 'hello',
    });
    expect(store.getSnapshot().unread).toBe(0);
    vi.mocked(room.sendData).mockRejectedValueOnce(new Error('x'));
    await store.send('oops');
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ text: 'oops', failed: true });
    await store.send('   ');
    expect(store.getSnapshot().items).toHaveLength(2);
  });

  it('marks a message failed when there is no room, and too long text', async () => {
    const { store, room } = setup();
    await store.send('no room');
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ failed: true });
    store.attach(room);
    await store.send('a'.repeat(501));
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ failed: true });
    expect(room.sendData).not.toHaveBeenCalled();
  });

  it('removes its listeners on detach and clears everything on reset', () => {
    const { store, room, state, receive } = setup({ present: ['Ann'] });
    const listener = vi.fn();
    store.subscribe(listener);
    store.attach(room);
    receive('hi');
    store.reset();
    expect(state.data).toBeNull();
    expect(state.presence).toBeNull();
    expect(store.getSnapshot()).toEqual({
      items: [],
      unread: 0,
      chatClosed: false,
      ownerIdentity: null,
      meetingStartedAt: null,
      subtitlesOn: [],
    });
    expect(listener).toHaveBeenCalled();
  });

  describe('meeting start line', () => {
    const meta = (name: string, at: number) => JSON.stringify({ startedBy: name, startedAt: at });

    it('shows one started line from the room metadata for a late joiner, and uses it for the timer', () => {
      const { store, room, state } = setup({ present: ['Bob'], meta: meta('Ann', 50_000) });
      state.joiners = [{ name: 'Bob', joinedAt: 70_000 }];
      store.attach(room);
      const snap = store.getSnapshot();
      expect(snap.items[0]).toEqual({ id: 'started', kind: 'started', name: 'Ann', at: 50_000 });
      expect(snap.items.filter((i) => i.kind === 'started')).toHaveLength(1);
      expect(snap.meetingStartedAt).toBe(50_000);
    });

    it('adds the line when the metadata arrives after connecting, without a duplicate', () => {
      const { store, room, state } = setup();
      state.joiners = [{ name: 'Me', joinedAt: 90_000 }];
      store.attach(room);
      expect(store.getSnapshot().items[0]).toMatchObject({
        kind: 'started',
        name: 'Me',
        at: 90_000,
      });
      state.metaListener?.(meta('Ann', 50_000));
      state.metaListener?.(meta('Eve', 10_000)); // a later change is ignored
      const items = store.getSnapshot().items;
      expect(items.filter((i) => i.kind === 'started')).toEqual([
        { id: 'started', kind: 'started', name: 'Ann', at: 50_000 },
      ]);
      expect(store.getSnapshot().meetingStartedAt).toBe(50_000);
    });

    it('falls back to the earliest present person, which never moves later', () => {
      const { store, room, state } = setup();
      state.joiners = [
        { name: 'Me', joinedAt: 90_000 },
        { name: 'Ann', joinedAt: 60_000 },
      ];
      store.attach(room);
      expect(store.getSnapshot().items[0]).toMatchObject({ name: 'Ann', at: 60_000 });
      state.joiners = [{ name: 'Me', joinedAt: 90_000 }]; // Ann left
      state.presence?.({ kind: 'left', id: 'a', name: 'Ann', joinedAt: null });
      expect(store.getSnapshot().items[0]).toMatchObject({ name: 'Ann', at: 60_000 });
    });

    it('shows no line when nothing is known, and ignores spoofed metadata', () => {
      const { store, room, state } = setup({ meta: '{"startedBy":"Boss","startedAt":1,"x":1}' });
      store.attach(room);
      expect(store.getSnapshot().items.some((i) => i.kind === 'started')).toBe(false);
      state.metaListener?.('garbage');
      state.metaListener?.(meta('', 5));
      expect(store.getSnapshot().items.some((i) => i.kind === 'started')).toBe(false);
    });

    it('is cleared on reset', () => {
      const { store, room } = setup({ meta: meta('Ann', 50_000) });
      store.attach(room);
      store.reset();
      expect(store.getSnapshot().items).toEqual([]);
    });
  });

  describe('closed chat', () => {
    const OWNER = 'user:11111111-1111-1111-1111-111111111111';
    const meta = (closed: boolean) =>
      JSON.stringify({ ownerIdentity: OWNER, ...(closed ? { chatClosed: true } : {}) });

    it('exposes the owner from the metadata, null until known, updated live', () => {
      const { store, room, state } = setup();
      store.attach(room);
      expect(store.getSnapshot().ownerIdentity).toBeNull();
      const before = store.getSnapshot();
      state.metaListener?.('garbage');
      expect(store.getSnapshot()).toBe(before); // nothing changed: same reference
      state.metaListener?.(meta(false));
      expect(store.getSnapshot().ownerIdentity).toBe(OWNER);
      const after = store.getSnapshot();
      state.metaListener?.(meta(false));
      expect(store.getSnapshot()).toBe(after);
    });

    it('has no line on the first reading, even when closed, only the flag', () => {
      const { store, room } = setup({ meta: meta(true) });
      store.attach(room);
      expect(store.getSnapshot().chatClosed).toBe(true);
      expect(store.getSnapshot().items.some((i) => i.kind === 'chat-closed')).toBe(false);
    });

    it('adds a line when the owner closes and reopens the chat, and follows the flag live', () => {
      const { store, room, state } = setup({ meta: meta(false) });
      store.attach(room);
      state.metaListener?.(meta(true));
      expect(store.getSnapshot().chatClosed).toBe(true);
      expect(store.getSnapshot().items.at(-1)).toMatchObject({ kind: 'chat-closed' });
      state.metaListener?.(meta(true)); // same state: no new line
      expect(store.getSnapshot().items.filter((i) => i.kind === 'chat-closed')).toHaveLength(1);
      state.metaListener?.(meta(false));
      expect(store.getSnapshot().chatClosed).toBe(false);
      expect(store.getSnapshot().items.at(-1)).toMatchObject({ kind: 'chat-opened' });
    });

    it('ignores garbage metadata instead of reopening the chat', () => {
      const { store, room, state } = setup({ meta: meta(true) });
      store.attach(room);
      state.metaListener?.('garbage');
      state.metaListener?.('{"chatClosed":"no"}');
      expect(store.getSnapshot().chatClosed).toBe(true);
    });

    it('fails the send of a non-owner while closed, and lets the owner send', async () => {
      const { store, room } = setup({ meta: meta(true) });
      store.attach(room);
      await store.send('hello');
      expect(room.sendData).not.toHaveBeenCalled();
      expect(store.getSnapshot().items.at(-1)).toMatchObject({ failed: true });
    });

    it('lets the owner send while closed', async () => {
      const { store, room } = setup({ meta: meta(true), localId: OWNER });
      store.attach(room);
      await store.send('hello');
      expect(room.sendData).toHaveBeenCalledTimes(1);
      expect(store.getSnapshot().items.at(-1)).toMatchObject({ isLocal: true, text: 'hello' });
    });

    it('drops messages from non-owners while closed but keeps the owner messages', () => {
      const { store, room, receive } = setup({ meta: meta(true) });
      store.attach(room);
      receive('from a guest', 'guest:a', 'Ann');
      expect(store.getSnapshot().items.some((i) => i.kind === 'message')).toBe(false);
      receive('from the owner', OWNER, 'Olly');
      expect(store.getSnapshot().items.at(-1)).toMatchObject({ kind: 'message', senderId: OWNER });
    });
  });
});

describe('ChatStore subtitle notices', () => {
  const notice = (on: boolean, extra: Record<string, unknown> = {}) =>
    new TextEncoder().encode(JSON.stringify({ type: 'subtitles', on, ...extra }));

  it('shows the sender LiveKit reports, adds one system line per change, and forgets on leave', () => {
    const { store, room, state } = setup();
    store.attach(room);
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true), { id: 'a', name: 'Ann' });
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true), { id: 'a', name: 'Ann' }); // re-announce on join
    expect(store.getSnapshot().subtitlesOn).toEqual(['a']);
    const lines = store.getSnapshot().items.filter((i) => i.kind === 'subtitles');
    expect(lines).toEqual([
      { id: expect.any(String), kind: 'subtitles', name: 'Ann', on: true, at: 100_000 },
    ]);
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(false), { id: 'a', name: 'Ann' });
    expect(store.getSnapshot().subtitlesOn).toEqual([]);
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ kind: 'subtitles', on: false });
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true), { id: 'a', name: 'Ann' });
    state.presence?.({ kind: 'left', id: 'a', name: 'Ann', joinedAt: null });
    expect(store.getSnapshot().subtitlesOn).toEqual([]);
  });

  it('says AI answers are on when the notice carries it, and when only that changes', () => {
    const { store, room, state } = setup();
    store.attach(room);
    const from = { id: 'a', name: 'Ann' };
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true, { answers: true }), from);
    expect(store.getSnapshot().subtitlesOn).toEqual(['a']);
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ on: true, answers: true });
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true), from);
    expect(store.getSnapshot().subtitlesOn).toEqual(['a']);
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ on: true });
    expect(store.getSnapshot().items.at(-1)).not.toHaveProperty('answers');
  });

  it('sends the answers flag with your own notice', () => {
    const { store, room } = setup();
    store.attach(room);
    store.setSubtitlesOn(true, true);
    const bytes = vi.mocked(room.sendData).mock.calls.at(-1)?.[1] as Uint8Array;
    expect(new TextDecoder().decode(bytes)).toBe('{"type":"subtitles","on":true,"answers":true}');
    store.setSubtitlesOn(true, false);
    expect(room.sendData).toHaveBeenCalledTimes(2);
  });

  it('says the owner saves the subtitles when the notice carries the history flag', () => {
    const { store, room, state } = setup();
    store.attach(room);
    const from = { id: 'a', name: 'Ann' };
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true, { history: true }), from);
    expect(store.getSnapshot().items.at(-1)).toMatchObject({ on: true, history: true });
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true), from);
    expect(store.getSnapshot().items.at(-1)).not.toHaveProperty('history');
    expect(store.getSnapshot().subtitlesOn).toEqual(['a']);
  });

  it('sends the history flag with your own notice', () => {
    const { store, room } = setup();
    store.attach(room);
    store.setSubtitlesOn(true, false, true);
    const bytes = vi.mocked(room.sendData).mock.calls.at(-1)?.[1] as Uint8Array;
    expect(new TextDecoder().decode(bytes)).toBe('{"type":"subtitles","on":true,"history":true}');
    store.setSubtitlesOn(true, false, true);
    expect(room.sendData).toHaveBeenCalledTimes(1);
  });

  it('ignores a name in the payload, bad packets and floods', () => {
    const { store, room, state } = setup();
    store.attach(room);
    state.data?.(SUBTITLE_NOTICE_TOPIC, notice(true, { name: 'Eve' }), { id: 'a', name: 'Ann' });
    state.data?.(SUBTITLE_NOTICE_TOPIC, new Uint8Array(500), { id: 'a', name: 'Ann' });
    expect(store.getSnapshot().subtitlesOn).toEqual([]);
    for (let i = 0; i < 20; i++) {
      state.data?.(SUBTITLE_NOTICE_TOPIC, notice(i % 2 === 0), { id: 'a', name: 'Ann' });
    }
    expect(
      store.getSnapshot().items.filter((i) => i.kind === 'subtitles').length,
    ).toBeLessThanOrEqual(5);
  });

  it('publishes your own state on change, and again for a newcomer and after attach', () => {
    const { store, room, state } = setup();
    store.setSubtitlesOn(true); // before attach: sent when attached
    store.attach(room);
    expect(room.sendData).toHaveBeenCalledTimes(1);
    expect(room.sendData).toHaveBeenLastCalledWith(SUBTITLE_NOTICE_TOPIC, expect.any(Uint8Array));
    state.presence?.({ kind: 'joined', id: 'b', name: 'Bob', joinedAt: 1 });
    expect(room.sendData).toHaveBeenCalledTimes(2);
    store.setSubtitlesOn(false);
    expect(room.sendData).toHaveBeenCalledTimes(3);
    store.setSubtitlesOn(false); // no change, nothing sent
    expect(room.sendData).toHaveBeenCalledTimes(3);
  });
});
