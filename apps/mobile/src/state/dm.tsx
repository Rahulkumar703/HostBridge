import {
  dropClosedRooms,
  type AnyConversation,
  type DmCallMedia,
  type DmMessage,
  type DmPeer,
} from '@hostbridge/shared';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { ApiFailure } from '../lib/api';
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
  type LocalMessage,
} from '../lib/dm';
import {
  applyCallUpdatesToConversations,
  applyCallUpdatesToLists,
  mergeAnyConversations,
  openConversations,
} from '../lib/conversations';
import { dm } from '../lib/messaging';
import { useStore } from './store';

interface DmState {
  conversations: AnyConversation[];
  /** True after the first list answer. */
  loaded: boolean;
  error: string | null;
  messages: Record<string, LocalMessage[]>;
  /** Older pages still exist for this conversation. */
  hasOlder: Record<string, boolean>;
  me: { discoverable: boolean } | null;
}

interface Dm extends DmState {
  refresh(): Promise<void>;
  /** Tell the poller which chat is open (faster polling); null for the list. */
  setActive(id: string | null): void;
  loadMessages(id: string): Promise<void>;
  loadOlder(id: string): Promise<void>;
  send(conversation: AnyConversation, text: string): void;
  retry(conversation: AnyConversation, clientId: string): void;
  markRead(id: string, lastReadId: string): void;
  open(peer: DmPeer): Promise<AnyConversation>;
  startCall(id: string, media: DmCallMedia): Promise<string>;
  setDiscoverable(value: boolean): Promise<void>;
}

const Ctx = createContext<Dm | null>(null);

export function useDm(): Dm {
  const value = useContext(Ctx);
  if (!value) throw new Error('DmProvider missing');
  return value;
}

/** For screens that also run for guests (the call): null when nobody is signed in. */
export function useDmOptional(): Dm | null {
  return useContext(Ctx);
}

/** Foreground list poll: short so an incoming call rings within a few seconds (POLL_LIST_MS stays for desktop). */
const RING_POLL_MS = Math.min(POLL_LIST_MS, 3000);

function describe(e: unknown): string {
  return e instanceof ApiFailure ? e.message : 'Something went wrong.';
}

/** Conversations, messages and the polling loop for the signed-in account. */
export function DmProvider({ children }: { children: ReactNode }) {
  const { withAuth, session } = useStore();
  const userId = session?.user.id ?? '';
  const [state, setState] = useState<DmState>({
    conversations: [],
    loaded: false,
    error: null,
    messages: {},
    hasOlder: {},
    me: null,
  });
  const cursor = useRef('0');
  const callCursor = useRef<string | undefined>(undefined);
  const active = useRef<string | null>(null);
  const failures = useRef(0);
  const nextBefore = useRef<Record<string, string | null>>({});
  const wake = useRef<(() => void) | null>(null);
  const appActive = useRef(AppState.currentState === 'active');

  const addMessages = useCallback((incoming: readonly DmMessage[]) => {
    if (incoming.length === 0) return;
    setState((s) => {
      const messages = { ...s.messages };
      const byConv = new Map<string, DmMessage[]>();
      for (const m of incoming)
        byConv.set(m.conversationId, [...(byConv.get(m.conversationId) ?? []), m]);
      for (const [id, list] of byConv) messages[id] = mergeMessages(messages[id] ?? [], list);
      return { ...s, messages };
    });
    for (const m of incoming) if (compareIds(m.id, cursor.current) > 0) cursor.current = m.id;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const list = await withAuth((u, t) => dm.conversations(u, t));
      setState((s) => ({
        ...s,
        conversations: openConversations(list),
        loaded: true,
        error: null,
      }));
      const start = list.reduce(
        (max, c) =>
          c.lastMessage && compareIds(c.lastMessage.id, max) > 0 ? c.lastMessage.id : max,
        cursor.current,
      );
      cursor.current = start;
      failures.current = 0;
    } catch (e) {
      failures.current += 1;
      setState((s) => ({ ...s, loaded: true, error: describe(e) }));
    }
  }, [withAuth]);

  const syncOnce = useCallback(async () => {
    try {
      let more = true;
      while (more) {
        const res = await withAuth((u, t) => dm.sync(u, t, cursor.current, callCursor.current));
        addMessages(res.messages);
        if (compareIds(res.cursor, cursor.current) > 0) cursor.current = res.cursor;
        const updates = res.callUpdates ?? [];
        const openIds = res.roomConversationIds;
        if (res.conversations.length > 0 || updates.length > 0 || openIds) {
          setState((s) => {
            let conversations = openConversations(
              mergeAnyConversations(s.conversations, res.conversations),
            );
            if (openIds) conversations = dropClosedRooms(conversations, openIds);
            return {
              ...s,
              conversations: applyCallUpdatesToConversations(conversations, updates),
              messages: applyCallUpdatesToLists(s.messages, updates),
            };
          });
        }
        if (res.callCursor && compareIds(res.callCursor, callCursor.current ?? '0') > 0) {
          callCursor.current = res.callCursor;
        }
        more = res.hasMore;
      }
      failures.current = 0;
      setState((s) => (s.error ? { ...s, error: null } : s));
    } catch (e) {
      failures.current += 1;
      setState((s) => ({ ...s, error: describe(e) }));
    }
  }, [withAuth, addMessages]);

  // Start: load the list and my profile; then poll while the app is in the foreground.
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    void withAuth((u, t) => dm.me(u, t))
      .then((me) => !stopped && setState((s) => ({ ...s, me })))
      .catch(() => undefined);

    const tick = async () => {
      if (stopped) return;
      if (appActive.current) await syncOnce();
      if (stopped) return;
      const base = active.current ? POLL_CHAT_MS : RING_POLL_MS;
      timer = setTimeout(() => void tick(), nextPollDelay(base, failures.current));
    };
    wake.current = () => {
      if (timer) clearTimeout(timer);
      void tick();
    };
    void refresh().then(() => void tick());

    const sub = AppState.addEventListener('change', (next) => {
      const wasActive = appActive.current;
      appActive.current = next === 'active';
      if (!wasActive && appActive.current) wake.current?.(); // catch up at once
    });
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      sub.remove();
      wake.current = null;
    };
  }, [withAuth, refresh, syncOnce]);

  const setActive = useCallback((id: string | null) => {
    const changed = active.current !== id;
    active.current = id;
    if (changed && id) wake.current?.();
  }, []);

  const loadMessages = useCallback(
    async (id: string) => {
      try {
        const page = await withAuth((u, t) => dm.messages(u, t, id));
        nextBefore.current[id] = page.nextBefore;
        setState((s) => ({ ...s, hasOlder: { ...s.hasOlder, [id]: page.nextBefore !== null } }));
        addMessages(page.messages);
      } catch (e) {
        setState((s) => ({ ...s, error: describe(e) }));
      }
    },
    [withAuth, addMessages],
  );

  const loadOlder = useCallback(
    async (id: string) => {
      const before = nextBefore.current[id];
      if (!before) return;
      try {
        const page = await withAuth((u, t) => dm.messages(u, t, id, before));
        nextBefore.current[id] = page.nextBefore;
        setState((s) => ({ ...s, hasOlder: { ...s.hasOlder, [id]: page.nextBefore !== null } }));
        addMessages(page.messages);
      } catch {
        /* the next scroll to the top tries again */
      }
    },
    [withAuth, addMessages],
  );

  const transmit = useCallback(
    async (conversation: AnyConversation, text: string, clientId: string) => {
      try {
        const sent = await withAuth((u, t) => dm.send(u, t, conversation.id, text, clientId));
        setState((s) => ({
          ...s,
          messages: {
            ...s.messages,
            [conversation.id]: confirmMessage(s.messages[conversation.id] ?? [], sent),
          },
          conversations: mergeAnyConversations(s.conversations, [
            { ...conversation, lastMessage: sent, lastMessageAt: sent.createdAt },
          ]),
        }));
        if (compareIds(sent.id, cursor.current) > 0) cursor.current = sent.id;
      } catch {
        setState((s) => ({
          ...s,
          messages: {
            ...s.messages,
            [conversation.id]: markFailed(s.messages[conversation.id] ?? [], clientId),
          },
        }));
      }
    },
    [withAuth],
  );

  const send = useCallback(
    (conversation: AnyConversation, text: string) => {
      const pending = pendingMessage(conversation.id, userId, text);
      setState((s) => ({
        ...s,
        messages: {
          ...s.messages,
          [conversation.id]: mergeMessages([pending, ...(s.messages[conversation.id] ?? [])], []),
        },
      }));
      void transmit(conversation, text, pending.clientId);
    },
    [transmit, userId],
  );

  const retry = useCallback(
    (conversation: AnyConversation, clientId: string) => {
      const item = state.messages[conversation.id]?.find((m) => m.clientId === clientId);
      if (!item?.text) return;
      setState((s) => ({
        ...s,
        messages: {
          ...s.messages,
          [conversation.id]: markSending(s.messages[conversation.id] ?? [], clientId),
        },
      }));
      void transmit(conversation, item.text, clientId);
    },
    [state.messages, transmit],
  );

  const markRead = useCallback(
    (id: string, lastReadId: string) => {
      setState((s) => ({
        ...s,
        conversations: s.conversations.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
      }));
      void withAuth((u, t) => dm.markRead(u, t, id, lastReadId)).catch(() => undefined);
    },
    [withAuth],
  );

  const open = useCallback(
    async (peer: DmPeer) => {
      const conversation = await withAuth((u, t) => dm.openConversation(u, t, peer.id));
      setState((s) => ({
        ...s,
        conversations: mergeAnyConversations(s.conversations, [conversation]),
      }));
      return conversation;
    },
    [withAuth],
  );

  const startCall = useCallback(
    async (id: string, media: DmCallMedia) => {
      const result = await withAuth((u, t) => dm.startCall(u, t, id, media));
      addMessages([result.message]);
      return result.roomCode;
    },
    [withAuth, addMessages],
  );

  const setDiscoverable = useCallback(
    async (value: boolean) => {
      const me = await withAuth((u, t) => dm.setDiscoverable(u, t, value));
      setState((s) => ({ ...s, me }));
    },
    [withAuth],
  );

  const value = useMemo<Dm>(
    () => ({
      ...state,
      refresh,
      setActive,
      loadMessages,
      loadOlder,
      send,
      retry,
      markRead,
      open,
      startCall,
      setDiscoverable,
    }),
    [
      state,
      refresh,
      setActive,
      loadMessages,
      loadOlder,
      send,
      retry,
      markRead,
      open,
      startCall,
      setDiscoverable,
    ],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
