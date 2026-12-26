import {
  POLL_CHAT_MS,
  POLL_LIST_MS,
  compareIds,
  confirmMessage,
  markFailed,
  markSending,
  mergeMessages,
  nextPollDelay,
  pendingMessage,
  applyCallUpdates,
  newClientId,
  type SubtitleCard,
  type AnyConversation,
  type DirectConversation,
  type DmCallMedia,
  type DmMessage,
  type DmPeer,
  type LocalMessage,
  type Receipt,
  type RecentRoom,
  type RoomMessageResponse,
} from '@hostbridge/shared';
import { mergeAny, visibleConversations } from './conversations';
import { loadHidden, saveHidden } from './hiddenMessages';
import { ApiError } from '../api/apiClient';
import type { MessagingApi } from '../api/messagingClient';

/** While a call is on, nobody looks at the messages: poll slowly. */
export const POLL_IN_CALL_MS = 30_000;
/**
 * Only with "Incoming call popup" on (ADR-0029): the list is polled this often while the window is
 * shown, so a ringing call shows within ~3 s. Otherwise the normal POLL_LIST_MS applies.
 */
export const POLL_RING_MS = 3000;
/**
 * Only with "Check for calls while hidden" on (ADR-0029): one tiny GET /m/sync?wait=0 (a few hundred
 * bytes when nothing is new) so a call can still raise a notification. Otherwise a hidden window
 * makes no request at all.
 */
export const POLL_HIDDEN_MS = 15_000;

/** The call alert switches that change polling (both off by default). */
export interface PollAlerts {
  ring: boolean;
  hidden: boolean;
}

export interface DmState {
  conversations: AnyConversation[];
  /** True after the first list answer (or failure). */
  loaded: boolean;
  /** A problem to show, or null. */
  error: 'unreachable' | 'failed' | null;
  messages: Record<string, LocalMessage[]>;
  /** Older pages still exist for this conversation. */
  hasOlder: Record<string, boolean>;
  /** People from your chats who are online now; null while not known (also with an older server). */
  online: ReadonlySet<string> | null;
  /** How far the others have got, by conversation; null with an older server. */
  receipts: Record<string, Receipt> | null;
  /** Whether others can find me; null until known. */
  discoverable: boolean | null;
  /** Saved rooms (ADR-0028); null until loaded. */
  recentRooms: RecentRoom[] | null;
  /** The saved rooms could not be loaded or changed. */
  recentRoomsError: boolean;
}

/** What the screens use. The real implementation is DmStore; tests use fakes. */
export interface DmStoreApi {
  subscribe(listener: () => void): () => void;
  getState(): DmState;
  /** Start for a signed-in person (loads the list and begins polling while shown). */
  start(userId: string): void;
  /** Stop everything and forget all data (sign-out). */
  stop(): void;
  /** False while the window is hidden: no polling then. */
  setVisible(visible: boolean): void;
  setInCall(inCall: boolean): void;
  /** Polling that exists only for call alerts (ADR-0029); both false by default. */
  setAlerts(alerts: PollAlerts): void;
  /** The open conversation (faster polling); null for the list. */
  setActive(id: string | null): void;
  refresh(): Promise<void>;
  loadMessages(id: string): Promise<void>;
  loadOlder(id: string): Promise<void>;
  send(conversation: AnyConversation, text: string): void;
  /** Like `send`, but resolves true when the server stored it and false when it failed. */
  sendText(conversation: AnyConversation, text: string): Promise<boolean>;
  /** Sends a subtitle card to a chat (room or direct). True when it was stored. */
  sendCard(conversation: AnyConversation, card: SubtitleCard): Promise<boolean>;
  retry(conversation: AnyConversation, clientId: string): void;
  /** "Delete for me": hides messages on this PC only (remembered per account). */
  hideMessages(conversationId: string, ids: readonly string[]): void;
  /** "Delete for everyone": your own text or subtitle message. True when the server did it. */
  deleteForEveryone(conversation: AnyConversation, messageId: string): Promise<boolean>;
  markRead(id: string, lastReadId: string): void;
  open(peer: DmPeer): Promise<DirectConversation>;
  loadRecentRooms(): Promise<void>;
  /** An in-call message the server stored: shown in its room chat. */
  adoptRoomMessage(result: RoomMessageResponse): void;
  startCall(id: string, media: DmCallMedia): Promise<string>;
  setDiscoverable(value: boolean): Promise<void>;
  searchUsers(q: string): Promise<DmPeer[]>;
}

export interface DmStoreDeps {
  api: MessagingApi;
  getAccessToken(): Promise<string | null>;
  /** A fresh token after a 401 (forces a refresh). */
  refreshAccessToken(): Promise<string | null>;
  /** Called when the session cannot be kept: sign out. */
  signOut(): void;
}

const EMPTY: DmState = {
  conversations: [],
  loaded: false,
  error: null,
  messages: {},
  hasOlder: {},
  online: null,
  receipts: null,
  discoverable: null,
  recentRooms: null,
  recentRoomsError: false,
};

class Unauthorized extends Error {}

export class DmStore implements DmStoreApi {
  private state: DmState = EMPTY;
  private readonly listeners = new Set<() => void>();
  private userId = '';
  private running = false;
  private visible = true;
  private inCall = false;
  private alerts: PollAlerts = { ring: false, hidden: false };
  private active: string | null = null;
  private cursor = '0';
  private callCursor = '0';
  /** Delete cursor: undefined until the first sync tells the current one. */
  private deletedCursor: string | undefined;
  /** Which receipts we have; undefined until a server sends them (older ones refuse the question). */
  private receiptsTag: string | undefined;
  private hidden = new Set<string>();
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private polling = false;
  private generation = 0;
  /**
   * The Rooms view asked for recent rooms. A start bumps the generation and drops a reply that was
   * still on its way (the view asks on mount, before the app starts the store), so start asks again.
   */
  private wantRecentRooms = false;
  private readonly nextBefore: Record<string, string | null> = {};

  constructor(private readonly deps: DmStoreDeps) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState = (): DmState => this.state;

  private set(patch: Partial<DmState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of [...this.listeners]) listener();
  }

  start(userId: string): void {
    if (this.running && this.userId === userId) return;
    this.stop();
    this.running = true;
    this.userId = userId;
    this.hidden = loadHidden(userId);
    const generation = this.generation;
    void this.request((t) => this.deps.api.me(t))
      .then((me) => {
        if (generation === this.generation) this.set({ discoverable: me.discoverable });
      })
      .catch(() => undefined);
    void this.refresh().then(() => {
      if (generation === this.generation) this.schedule(0);
    });
    if (this.wantRecentRooms) void this.loadRecentRooms();
  }

  stop(): void {
    this.generation++;
    this.running = false;
    this.userId = '';
    this.cursor = '0';
    this.callCursor = '0';
    this.deletedCursor = undefined;
    this.receiptsTag = undefined;
    this.hidden = new Set();
    this.failures = 0;
    for (const key of Object.keys(this.nextBefore)) delete this.nextBefore[key];
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    this.state = EMPTY;
    for (const listener of [...this.listeners]) listener();
  }

  setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!this.running) return;
    // Shown: catch up at once. Hidden: nothing, unless "Check for calls while hidden" is on.
    if (visible) this.schedule(0);
    else if (!this.polling) this.reschedule();
  }

  setAlerts(alerts: PollAlerts): void {
    if (this.alerts.ring === alerts.ring && this.alerts.hidden === alerts.hidden) return;
    this.alerts = { ...alerts };
    if (this.running && !this.polling) this.reschedule();
  }

  /** Arms the one timer for the current state, or none at all when this state needs no polling. */
  private reschedule(): void {
    const interval = this.baseInterval();
    if (interval === null) {
      if (this.timer) clearTimeout(this.timer);
      this.timer = undefined;
    } else this.schedule(interval);
  }

  setInCall(inCall: boolean): void {
    if (this.inCall === inCall) return;
    this.inCall = inCall;
    if (this.running && !this.polling) this.reschedule();
  }

  setActive(id: string | null): void {
    const changed = this.active !== id;
    this.active = id;
    if (changed && id && this.running && this.visible && !this.inCall) this.schedule(0);
  }

  /** Milliseconds to the next poll, or null for none (hidden window without the opt-in). */
  private baseInterval(): number | null {
    if (this.inCall) return POLL_IN_CALL_MS;
    if (!this.visible) return this.alerts.hidden ? POLL_HIDDEN_MS : null;
    if (this.active) return POLL_CHAT_MS;
    return this.alerts.ring ? POLL_RING_MS : POLL_LIST_MS;
  }

  /** One timer at a time, and none while signed out. */
  private schedule(delay: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.running) return;
    this.timer = setTimeout(() => void this.tick(), delay);
  }

  private async tick(): Promise<void> {
    this.timer = undefined;
    if (!this.running || this.polling) return;
    this.polling = true;
    const generation = this.generation;
    try {
      await this.syncOnce();
    } finally {
      this.polling = false;
    }
    if (generation !== this.generation) {
      // Signed in again meanwhile: that start could not poll, because this one was still waiting.
      this.schedule(0);
      return;
    }
    const interval = this.baseInterval();
    if (interval !== null) this.schedule(nextPollDelay(interval, this.failures));
  }

  /** A call with the token; on 401 refreshes once and retries, then signs out. */
  private async request<T>(fn: (token: string) => Promise<T>): Promise<T> {
    const token = await this.deps.getAccessToken();
    if (!token) throw new Unauthorized();
    try {
      return await fn(token);
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    const fresh = await this.deps.refreshAccessToken();
    if (!fresh) {
      this.deps.signOut();
      throw new Unauthorized();
    }
    try {
      return await fn(fresh);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        this.deps.signOut();
        throw new Unauthorized();
      }
      throw error;
    }
  }

  private problem(error: unknown): 'unreachable' | 'failed' {
    return error instanceof ApiError && error.status === 0 ? 'unreachable' : 'failed';
  }

  private addMessages(all: readonly DmMessage[]): void {
    const incoming = this.hidden.size === 0 ? all : all.filter((m) => !this.hidden.has(m.id));
    for (const m of all) if (compareIds(m.id, this.cursor) > 0) this.cursor = m.id;
    if (incoming.length === 0) return;
    const messages = { ...this.state.messages };
    const byConversation = new Map<string, DmMessage[]>();
    for (const m of incoming) {
      byConversation.set(m.conversationId, [...(byConversation.get(m.conversationId) ?? []), m]);
    }
    for (const [id, list] of byConversation) messages[id] = mergeMessages(messages[id] ?? [], list);
    this.set({ messages });
  }

  /**
   * Messages the sender deleted for everyone. Only ones already on screen change; a chat that is
   * not loaded gets the tombstone when its page loads. The message cursor is left alone on purpose.
   */
  private applyDeleted(deleted: readonly DmMessage[]): void {
    if (deleted.length === 0) return;
    const byId = new Map(deleted.map((m) => [m.id, m]));
    const messages: Record<string, LocalMessage[]> = {};
    let changed = false;
    for (const [id, list] of Object.entries(this.state.messages)) {
      messages[id] = list.map((m) => {
        const tomb = m.status === undefined ? byId.get(m.id) : undefined;
        if (!tomb) return m;
        changed = true;
        return tomb;
      });
    }
    const conversations = this.state.conversations.map((c) => {
      const tomb = c.lastMessage ? byId.get(c.lastMessage.id) : undefined;
      return tomb ? { ...c, lastMessage: tomb } : c;
    });
    this.set({ ...(changed ? { messages } : {}), conversations });
  }

  async refresh(): Promise<void> {
    const generation = this.generation;
    try {
      const list = await this.request((t) => this.deps.api.conversations(t));
      if (generation !== this.generation) return;
      this.set({ conversations: visibleConversations(list), loaded: true, error: null });
      for (const c of list) {
        if (c.lastMessage && compareIds(c.lastMessage.id, this.cursor) > 0) {
          this.cursor = c.lastMessage.id;
        }
      }
      this.failures = 0;
    } catch (error) {
      if (generation !== this.generation) return;
      this.failures += 1;
      this.set({ loaded: true, error: this.problem(error) });
    }
  }

  private async syncOnce(): Promise<void> {
    const generation = this.generation;
    try {
      let more = true;
      while (more) {
        const res = await this.request((t) =>
          this.deps.api.sync(t, this.cursor, this.callCursor, this.deletedCursor, this.receiptsTag),
        );
        if (generation !== this.generation) return;
        this.addMessages(res.messages);
        this.applyDeleted(res.deletedMessages ?? []);
        if (res.deletedCursor) this.deletedCursor = res.deletedCursor;
        if (compareIds(res.cursor, this.cursor) > 0) this.cursor = res.cursor;
        this.applyCalls(res.callUpdates ?? []);
        if (res.callCursor && compareIds(res.callCursor, this.callCursor) > 0) {
          this.callCursor = res.callCursor;
        }
        if (res.conversations.length > 0 || res.roomConversationIds) {
          this.applyConversations(res.conversations, res.roomConversationIds);
        }
        this.applyOnline(res.onlineUserIds);
        this.receiptsTag = res.receiptsTag;
        if (res.receipts) {
          this.set({
            receipts: Object.fromEntries(res.receipts.map((r) => [r.conversationId, r])),
          });
        } else if (!res.receiptsTag && this.state.receipts) this.set({ receipts: null });
        more = res.hasMore;
      }
      this.failures = 0;
      if (this.state.error) this.set({ error: null });
    } catch (error) {
      if (generation !== this.generation) return;
      this.failures += 1;
      this.set({ error: this.problem(error), online: null }); // no longer known
    }
  }

  private applyOnline(ids: readonly string[] | undefined): void {
    const before = this.state.online;
    if (!ids) {
      if (before) this.set({ online: null });
      return;
    }
    if (before && before.size === ids.length && ids.every((id) => before.has(id))) return;
    this.set({ online: new Set(ids) });
  }

  /** Call cards whose outcome changed (answered, ended). */
  private applyCalls(updates: ReadonlyArray<{ messageId: string; call: DmMessage['call'] }>): void {
    const real = updates.filter(
      (u): u is { messageId: string; call: NonNullable<DmMessage['call']> } => !!u.call,
    );
    if (real.length === 0) return;
    const messages: Record<string, LocalMessage[]> = {};
    for (const [id, list] of Object.entries(this.state.messages)) {
      messages[id] = applyCallUpdates(list, real) as LocalMessage[];
    }
    this.set({ messages });
  }

  /** Merges changed conversations; room chats that are no longer open disappear with their messages. */
  private applyConversations(
    changed: readonly AnyConversation[],
    openRoomIds: readonly string[] | undefined,
  ): void {
    const merged = visibleConversations(mergeAny(this.state.conversations, changed), openRoomIds);
    const keep = new Set(merged.map((c) => c.id));
    const messages = { ...this.state.messages };
    let dropped = false;
    for (const id of Object.keys(messages)) {
      if (!keep.has(id) && this.state.conversations.some((c) => c.id === id)) {
        delete messages[id];
        delete this.nextBefore[id];
        dropped = true;
      }
    }
    const before = this.state.conversations;
    const same = merged.length === before.length && merged.every((c, i) => c === before[i]);
    if (!same || dropped) this.set({ conversations: merged, ...(dropped ? { messages } : {}) });
  }

  async loadMessages(id: string): Promise<void> {
    const generation = this.generation;
    try {
      const page = await this.request((t) => this.deps.api.messages(t, id));
      if (generation !== this.generation) return;
      this.nextBefore[id] = page.nextBefore;
      this.set({ hasOlder: { ...this.state.hasOlder, [id]: page.nextBefore !== null } });
      this.addMessages(page.messages);
    } catch (error) {
      if (generation === this.generation) this.set({ error: this.problem(error) });
    }
  }

  async loadOlder(id: string): Promise<void> {
    const before = this.nextBefore[id];
    if (!before) return;
    const generation = this.generation;
    try {
      const page = await this.request((t) => this.deps.api.messages(t, id, before));
      if (generation !== this.generation) return;
      this.nextBefore[id] = page.nextBefore;
      this.set({ hasOlder: { ...this.state.hasOlder, [id]: page.nextBefore !== null } });
      this.addMessages(page.messages);
    } catch {
      // asking again later tries again
    }
  }

  private async transmit(
    conversation: AnyConversation,
    text: string,
    clientId: string,
  ): Promise<boolean> {
    const generation = this.generation;
    try {
      const sent =
        conversation.kind === 'room'
          ? (
              await this.request((t) =>
                this.deps.api.sendRoomMessage(t, conversation.code, text, clientId),
              )
            ).message
          : await this.request((t) => this.deps.api.send(t, conversation.id, text, clientId));
      if (generation !== this.generation) return false;
      this.set({
        messages: {
          ...this.state.messages,
          [conversation.id]: confirmMessage(this.state.messages[conversation.id] ?? [], sent),
        },
        conversations: mergeAny(this.state.conversations, [
          { ...conversation, lastMessage: sent, lastMessageAt: sent.createdAt },
        ]),
      });
      if (compareIds(sent.id, this.cursor) > 0) this.cursor = sent.id;
      return true;
    } catch {
      if (generation !== this.generation) return false;
      this.set({
        messages: {
          ...this.state.messages,
          [conversation.id]: markFailed(this.state.messages[conversation.id] ?? [], clientId),
        },
      });
      return false;
    }
  }

  send(conversation: AnyConversation, text: string): void {
    void this.sendText(conversation, text);
  }

  sendText(conversation: AnyConversation, text: string): Promise<boolean> {
    const pending = pendingMessage(conversation.id, this.userId, text);
    this.set({
      messages: {
        ...this.state.messages,
        [conversation.id]: mergeMessages(
          [pending, ...(this.state.messages[conversation.id] ?? [])],
          [],
        ),
      },
    });
    return this.transmit(conversation, text, pending.clientId);
  }

  async sendCard(conversation: AnyConversation, card: SubtitleCard): Promise<boolean> {
    const clientId = newClientId();
    const generation = this.generation;
    try {
      if (conversation.kind === 'room') {
        const result = await this.request((t) =>
          this.deps.api.sendRoomSubtitles(t, conversation.code, clientId, card),
        );
        if (generation === this.generation) this.adoptRoomMessage(result);
      } else {
        const sent = await this.request((t) =>
          this.deps.api.sendSubtitles(t, conversation.id, clientId, card),
        );
        if (generation !== this.generation) return false;
        this.addMessages([sent]);
        this.set({
          conversations: mergeAny(this.state.conversations, [
            { ...conversation, lastMessage: sent, lastMessageAt: sent.createdAt },
          ]),
        });
        if (compareIds(sent.id, this.cursor) > 0) this.cursor = sent.id;
      }
      return true;
    } catch {
      return false;
    }
  }

  retry(conversation: AnyConversation, clientId: string): void {
    const item = this.state.messages[conversation.id]?.find((m) => m.clientId === clientId);
    if (!item?.text || item.status !== 'failed') return;
    this.set({
      messages: {
        ...this.state.messages,
        [conversation.id]: markSending(this.state.messages[conversation.id] ?? [], clientId),
      },
    });
    void this.transmit(conversation, item.text, clientId);
  }

  hideMessages(conversationId: string, ids: readonly string[]): void {
    if (ids.length === 0) return;
    const drop = new Set(ids);
    for (const id of ids) this.hidden.add(id);
    saveHidden(this.userId, this.hidden);
    const list = this.state.messages[conversationId];
    if (!list) return;
    this.set({
      messages: { ...this.state.messages, [conversationId]: list.filter((m) => !drop.has(m.id)) },
    });
  }

  async deleteForEveryone(conversation: AnyConversation, messageId: string): Promise<boolean> {
    const generation = this.generation;
    try {
      const tomb = await this.request((t) =>
        conversation.kind === 'room'
          ? this.deps.api.deleteRoomMessage(t, conversation.code, messageId)
          : this.deps.api.deleteMessage(t, conversation.id, messageId),
      );
      if (generation !== this.generation) return false;
      this.applyDeleted([{ ...tomb, deleted: true }]);
      return true;
    } catch {
      return false;
    }
  }

  markRead(id: string, lastReadId: string): void {
    this.set({
      conversations: this.state.conversations.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
    });
    void this.request((t) => this.deps.api.markRead(t, id, lastReadId)).catch(() => undefined);
  }

  async open(peer: DmPeer): Promise<DirectConversation> {
    const conversation = await this.request((t) => this.deps.api.openConversation(t, peer.id));
    this.set({ conversations: mergeAny(this.state.conversations, [conversation]) });
    return conversation;
  }

  async loadRecentRooms(): Promise<void> {
    this.wantRecentRooms = true;
    const generation = this.generation;
    try {
      const rooms = await this.request((t) => this.deps.api.recentRooms(t));
      if (generation === this.generation) this.set({ recentRooms: rooms, recentRoomsError: false });
    } catch {
      if (generation === this.generation) this.set({ recentRoomsError: true });
    }
  }

  adoptRoomMessage(result: RoomMessageResponse): void {
    this.addMessages([result.message]);
    if (!this.state.conversations.some((c) => c.id === result.conversationId)) void this.refresh();
  }

  async startCall(id: string, media: DmCallMedia): Promise<string> {
    const result = await this.request((t) => this.deps.api.startCall(t, id, media));
    this.addMessages([result.message]);
    return result.roomCode;
  }

  async setDiscoverable(value: boolean): Promise<void> {
    const me = await this.request((t) => this.deps.api.setDiscoverable(t, value));
    this.set({ discoverable: me.discoverable });
  }

  searchUsers(q: string): Promise<DmPeer[]> {
    return this.request((t) => this.deps.api.searchUsers(t, q));
  }
}
