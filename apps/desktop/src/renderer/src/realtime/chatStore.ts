import {
  CHAT_TOPIC,
  SUBTITLE_NOTICE_MAX_BYTES,
  SUBTITLE_NOTICE_TOPIC,
  SUBTITLE_PACKET_MAX_BYTES,
  SUBTITLE_TOPIC,
  decodeSubtitlePacket,
  encodeSubtitlePacket,
  type SubtitleCard,
  cleanChatText,
  decodeChatPacket,
  decodeSubtitleNoticeFull,
  encodeChatMessageV2,
  mergeLiveAndStored,
  newClientId,
  encodeSubtitleNotice,
  parseMeetingMetadata,
} from '@hostbridge/shared';
import { log } from '../log';
import type { CallChat, ChatItem, ChatSnapshot, RoomLike, StoredChatMessage } from './types';

/** Saves a sent message on the server (signed-in people only). Rejects with the reason. */
export type MessageStorer = (text: string, clientId: string) => Promise<void>;

export const CHAT_MAX_ITEMS = 200;
export const CHAT_RATE_LIMIT = { messages: 5, windowMs: 5000 } as const;

/** The part of the room the chat needs. */
export type ChatRoom = Pick<
  RoomLike,
  | 'sendData'
  | 'onData'
  | 'onPresence'
  | 'joinTimes'
  | 'joiners'
  | 'metadata'
  | 'onMetadata'
  | 'snapshotParticipants'
>;

interface Started {
  name: string;
  at: number;
  /** From the room metadata (final), or guessed from the earliest person present. */
  fromMetadata: boolean;
}

/**
 * In-call chat state (ADR-0015). Memory only: cleared by reset() on join and leave, no history for
 * late joiners. Works with useSyncExternalStore: getSnapshot keeps its reference until a change.
 */
export class ChatStore implements CallChat {
  private items: ChatItem[] = [];
  private unread = 0;
  private open = false;
  private start: number | null = null;
  private started: Started | null = null;
  /** null until the first valid metadata is read: the first reading never adds a line. */
  private chatClosed: boolean | null = null;
  private ownerIdentity: string | null = null;
  private snapshot: ChatSnapshot = {
    items: [],
    unread: 0,
    chatClosed: false,
    ownerIdentity: null,
    meetingStartedAt: null,
    subtitlesOn: [],
  };
  /** Other people whose subtitles are on, and whether yours are (memory only). */
  private subtitlesOn: readonly string[] = [];
  private readonly answersOn = new Set<string>();
  private readonly historyOn = new Set<string>();
  private localHistory = false;
  private localAnswers = false;
  private localSubtitles = false;
  private readonly listeners = new Set<() => void>();
  private storer: MessageStorer | null = null;
  private saving: boolean | null = null;
  private note: string | null = null;
  private room: ChatRoom | null = null;
  private detachers: Array<() => void> = [];
  private nextId = 0;
  private readonly recent = new Map<string, number[]>();
  private dropped = 0;

  constructor(private readonly now: () => number = Date.now) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): ChatSnapshot => this.snapshot;

  setOpen = (open: boolean): void => {
    if (this.open === open) return;
    this.open = open;
    if (open && this.unread > 0) {
      this.unread = 0;
      this.publish();
    }
  };

  /** Starts listening to a connected room. `seedPresent` lists the people already there. */
  attach(room: ChatRoom, seedPresent = true): void {
    this.detach();
    this.room = room;
    if (seedPresent) {
      for (const p of room.snapshotParticipants()) {
        if (!p.isLocal) this.add({ id: this.id(), kind: 'present', name: p.name });
      }
    }
    this.updateStart(room.joinTimes());
    this.start ??= this.now();
    this.updateFallback(room);
    this.applyMetadata(room.metadata());
    this.detachers.push(
      room.onMetadata((raw) => {
        if (this.applyMetadata(raw)) this.publish();
      }),
      room.onData((topic, bytes, sender) => this.receive(topic, bytes, sender)),
      room.onPresence((event) => {
        this.updateStart(room.joinTimes());
        this.updateStart(event.joinedAt === null ? [] : [event.joinedAt]);
        this.updateFallback(room);
        const at = event.kind === 'joined' ? (event.joinedAt ?? this.now()) : this.now();
        this.add({ id: this.id(), kind: event.kind, name: event.name, at });
        if (event.kind === 'left') this.setRemoteSubtitles(event.id, false);
        // A newcomer cannot know that yours are already on: tell them.
        else if (this.localSubtitles) this.announceSubtitles();
      }),
    );
    if (this.localSubtitles) this.announceSubtitles();
    this.publish();
  }

  /** Stops listening (the items stay, so the panel does not blink during a reconnect). */
  detach(): void {
    for (const stop of this.detachers) stop();
    this.detachers = [];
    this.room = null;
  }

  /** Forgets everything: on join and on leave. */
  reset(): void {
    this.detach();
    this.items = [];
    this.unread = 0;
    this.start = null;
    this.started = null;
    this.chatClosed = null;
    this.ownerIdentity = null;
    this.recent.clear();
    this.dropped = 0;
    this.subtitlesOn = [];
    this.answersOn.clear();
    this.historyOn.clear();
    this.localHistory = false;
    this.localSubtitles = false;
    this.localAnswers = false;
    this.storer = null;
    this.saving = null;
    this.note = null;
    this.publish();
  }

  /** Signed-in people save their messages (`storer`); guests pass null and chat live only. */
  setStorage(storer: MessageStorer | null): void {
    this.storer = storer;
    this.saving = storer !== null;
    this.note = null;
    this.publish();
  }

  /** Shows (or clears) the line about a message that could not be saved. */
  setNote(note: string | null): void {
    if (this.note === note) return;
    this.note = note;
    this.publish();
  }

  /** Stored messages are merged with the live ones; a client id seen live is never shown twice. */
  addStored = (messages: readonly StoredChatMessage[]): void => {
    const live = this.items.flatMap((i) =>
      i.kind === 'message' || i.kind === 'subtitle-card' ? [{ clientId: i.clientId ?? null }] : [],
    );
    const seen = new Set(live.map((m) => m.clientId));
    const fresh = mergeLiveAndStored(live, messages).filter(
      (m): m is StoredChatMessage => 'text' in m && !seen.has(m.clientId),
    );
    if (fresh.length === 0) return;
    const added: ChatItem[] = fresh
      .sort((a, b) => a.at - b.at)
      .map((m): ChatItem =>
        m.card
          ? {
              id: this.id(),
              kind: 'subtitle-card',
              senderId: m.senderId,
              senderName: m.senderName,
              isLocal: m.isLocal,
              card: m.card,
              at: m.at,
              clientId: m.clientId,
            }
          : {
              id: this.id(),
              kind: 'message',
              senderId: m.senderId,
              senderName: m.senderName,
              isLocal: m.isLocal,
              text: m.text,
              at: m.at,
              clientId: m.clientId,
            },
      );
    this.items = [...this.items, ...added].slice(-CHAT_MAX_ITEMS);
    if (!this.open) {
      this.unread += added.filter(
        (i) => (i.kind === 'message' || i.kind === 'subtitle-card') && !i.isLocal,
      ).length;
    }
    this.publish();
  };

  setSubtitlesOn = (on: boolean, answers = false, history = false): void => {
    const withAnswers = on && answers;
    const withHistory = on && history;
    if (
      this.localSubtitles === on &&
      this.localAnswers === withAnswers &&
      this.localHistory === withHistory
    )
      return;
    this.localSubtitles = on;
    this.localAnswers = withAnswers;
    this.localHistory = withHistory;
    this.announceSubtitles();
  };

  private announceSubtitles(): void {
    const room = this.room;
    if (!room) return;
    // Best effort: the owner may have closed data publishing, which only hides the notice.
    room
      .sendData(
        SUBTITLE_NOTICE_TOPIC,
        encodeSubtitleNotice(this.localSubtitles, this.localAnswers, this.localHistory),
      )
      .catch(() => {
        log.debug('chat', 'subtitle notice not sent');
      });
  }

  private setRemoteSubtitles(
    id: string,
    on: boolean,
    name?: string,
    answers = false,
    history = false,
  ): void {
    const wasOn = this.subtitlesOn.includes(id);
    const wasAnswers = this.answersOn.has(id);
    const wasHistory = this.historyOn.has(id);
    const flags = {
      ...(answers ? { answers: true } : {}),
      ...(history ? { history: true } : {}),
    };
    if (wasOn === on && wasAnswers === answers && wasHistory === history) return;
    if (answers) this.answersOn.add(id);
    else this.answersOn.delete(id);
    if (history) this.historyOn.add(id);
    else this.historyOn.delete(id);
    if (wasOn === on) {
      // Only a flag changed: say so in the chat; the list of people is unchanged.
      if (name !== undefined)
        this.add({ id: this.id(), kind: 'subtitles', name, on, ...flags, at: this.now() });
      return;
    }
    this.subtitlesOn = on ? [...this.subtitlesOn, id] : this.subtitlesOn.filter((x) => x !== id);
    if (name === undefined) this.publish();
    else this.add({ id: this.id(), kind: 'subtitles', name, on, ...flags, at: this.now() }); // publishes
  }

  send = async (text: string): Promise<void> => {
    const clean = cleanChatText(text);
    if (clean === '') return;
    const local = this.room?.snapshotParticipants().find((p) => p.isLocal);
    const blocked = this.chatClosed === true && local?.id !== this.ownerIdentity;
    const clientId = newClientId();
    const base = {
      id: this.id(),
      clientId,
      kind: 'message' as const,
      senderId: local?.id ?? 'local',
      senderName: local?.name ?? 'You',
      isLocal: true,
      text: clean,
      at: this.now(),
    };
    const bytes = encodeChatMessageV2(clean, clientId);
    const room = this.room;
    if (!bytes || !room || blocked) {
      this.add({ ...base, failed: true });
      return;
    }
    try {
      await room.sendData(CHAT_TOPIC, bytes);
    } catch {
      log.warn('chat', 'send failed');
      this.add({ ...base, failed: true, at: this.now() });
      return;
    }
    if (this.room !== room) return; // left while sending
    this.add({ ...base, at: this.now() });
    const storer = this.storer;
    if (storer) {
      // Saved in the background; the live copy is already shown. A failure only adds a note.
      storer(clean, clientId).catch(() => undefined);
    }
  };

  private receive(
    topic: string | undefined,
    bytes: Uint8Array,
    sender: { id: string; name: string },
  ): void {
    if (topic === SUBTITLE_NOTICE_TOPIC) {
      // The "subtitles on" notice has its own topic; cards use SUBTITLE_TOPIC (ADR-0030).
      if (bytes.byteLength > SUBTITLE_NOTICE_MAX_BYTES) return;
      if (!this.allow(`subtitles:${sender.id}`)) return;
      const notice = decodeSubtitleNoticeFull(bytes);
      if (notice) {
        this.setRemoteSubtitles(
          sender.id,
          notice.on,
          sender.name || 'Guest',
          notice.answers,
          notice.history,
        );
      }
      return;
    }
    if (topic === SUBTITLE_TOPIC) {
      this.receiveCard(bytes, sender);
      return;
    }
    if (topic !== CHAT_TOPIC) return;
    // Defence in depth: while the owner has the chat closed, only the owner's messages count.
    if (this.chatClosed === true && sender.id !== this.ownerIdentity) return;
    if (!this.allow(sender.id)) return;
    const packet = decodeChatPacket(bytes);
    if (packet === null) return;
    const { text, cid } = packet;
    if (cid && this.items.some((i) => i.kind === 'message' && i.clientId === cid)) return;
    this.add({
      id: this.id(),
      kind: 'message',
      ...(cid ? { clientId: cid } : {}),
      senderId: sender.id,
      senderName: sender.name || 'Guest',
      isLocal: false,
      text,
      at: this.now(),
    });
  }

  /** A live subtitle card. The sender is the one LiveKit reports, never a field of the packet. */
  private receiveCard(bytes: Uint8Array, sender: { id: string; name: string }): void {
    // Same rule as chat: while the owner has the chat closed, only the owner's cards count.
    if (this.chatClosed === true && sender.id !== this.ownerIdentity) return;
    if (bytes.byteLength > SUBTITLE_PACKET_MAX_BYTES) return;
    const local = this.room?.snapshotParticipants().find((p) => p.isLocal);
    if (local && sender.id === local.id) return; // your own echo
    if (!this.allow(`card:${sender.id}`)) return;
    const packet = decodeSubtitlePacket(bytes);
    if (packet === null) return;
    if (this.hasClientId(packet.cid)) return;
    this.add({
      id: this.id(),
      kind: 'subtitle-card',
      senderId: sender.id,
      senderName: sender.name || 'Guest',
      isLocal: false,
      card: packet.card,
      at: this.now(),
      clientId: packet.cid,
    });
  }

  private hasClientId(cid: string): boolean {
    return this.items.some(
      (i) => (i.kind === 'message' || i.kind === 'subtitle-card') && i.clientId === cid,
    );
  }

  /** Publishes a card on the subtitle topic and shows it in your own panel (ADR-0030). */
  sendSubtitleCard = async (card: SubtitleCard, clientId: string): Promise<boolean> => {
    const room = this.room;
    const local = room?.snapshotParticipants().find((p) => p.isLocal);
    if (!room || (this.chatClosed === true && local?.id !== this.ownerIdentity)) return false;
    const bytes = encodeSubtitlePacket(card, clientId);
    if (!bytes) return false;
    try {
      await room.sendData(SUBTITLE_TOPIC, bytes);
    } catch {
      log.warn('chat', 'subtitle card not sent live');
      return false;
    }
    if (this.room !== room) return false; // left while sending
    if (!this.hasClientId(clientId)) {
      this.add({
        id: this.id(),
        kind: 'subtitle-card',
        senderId: local?.id ?? 'local',
        senderName: local?.name ?? 'You',
        isLocal: true,
        card,
        at: this.now(),
        clientId,
      });
    }
    return true;
  };

  isLive = (): boolean => this.room !== null;

  /** At most 5 messages per sender per 5 seconds; the rest are dropped and only counted. */
  private allow(senderId: string): boolean {
    const now = this.now();
    const times = (this.recent.get(senderId) ?? []).filter(
      (t) => now - t < CHAT_RATE_LIMIT.windowMs,
    );
    if (times.length >= CHAT_RATE_LIMIT.messages) {
      this.recent.set(senderId, times);
      this.dropped += 1;
      if (this.dropped === 1 || this.dropped % 25 === 0) {
        log.warn('chat', 'messages dropped (rate limit)', { dropped: this.dropped });
      }
      return false;
    }
    times.push(now);
    this.recent.set(senderId, times);
    return true;
  }

  /** The start is the earliest known join and never moves later. */
  private updateStart(times: readonly number[]): void {
    const earliest = Math.min(...times.filter((t) => Number.isFinite(t)));
    if (!Number.isFinite(earliest)) return;
    this.start = this.start === null ? earliest : Math.min(this.start, earliest);
  }

  /**
   * Reads the room metadata (invalid or empty text changes nothing). Who started the meeting
   * is taken once; "chat closed" and the owner follow every change, with a system line when
   * the chat state changes after it was first known. Returns true when something changed.
   */
  private applyMetadata(raw: string): boolean {
    const meta = parseMeetingMetadata(raw);
    if (!meta) return false;
    let changed = false;
    if (
      !this.started?.fromMetadata &&
      meta.startedBy !== undefined &&
      meta.startedAt !== undefined
    ) {
      this.started = { name: meta.startedBy, at: meta.startedAt, fromMetadata: true };
      changed = true;
    }
    const owner = meta.ownerIdentity ?? this.ownerIdentity;
    if (owner !== this.ownerIdentity) {
      this.ownerIdentity = owner;
      changed = true;
    }
    const closed = meta.chatClosed === true;
    if (closed !== this.chatClosed) {
      const before = this.chatClosed;
      this.chatClosed = closed;
      changed = true;
      if (before !== null) {
        // add() publishes by itself.
        this.add({ id: this.id(), kind: closed ? 'chat-closed' : 'chat-opened', at: this.now() });
      }
    }
    return changed;
  }

  /** Without metadata: the earliest person present, never replaced by a later one. */
  private updateFallback(room: ChatRoom): void {
    if (this.started?.fromMetadata) return;
    for (const { name, joinedAt } of room.joiners()) {
      if (!Number.isFinite(joinedAt)) continue;
      if (!this.started || joinedAt < this.started.at) {
        this.started = { name: name || 'Guest', at: joinedAt, fromMetadata: false };
      }
    }
  }

  private id(): string {
    return `c${++this.nextId}`;
  }

  private add(item: ChatItem): void {
    this.items = [...this.items, item].slice(-CHAT_MAX_ITEMS);
    if ((item.kind === 'message' || item.kind === 'subtitle-card') && !item.isLocal && !this.open) {
      this.unread += 1;
    }
    this.publish();
  }

  private publish(): void {
    const started = this.started;
    this.snapshot = {
      // One "started" line at the top, never duplicated and not counted in the 200 limit.
      items: started
        ? [{ id: 'started', kind: 'started', name: started.name, at: started.at }, ...this.items]
        : this.items,
      unread: this.unread,
      chatClosed: this.chatClosed === true,
      ownerIdentity: this.ownerIdentity,
      meetingStartedAt: started?.at ?? this.start,
      subtitlesOn: this.subtitlesOn,
      ...(this.saving === null ? {} : { saving: this.saving }),
      ...(this.note === null ? {} : { note: this.note }),
    };
    for (const listener of [...this.listeners]) listener();
  }
}
