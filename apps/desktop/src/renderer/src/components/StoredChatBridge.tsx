import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type { DmStoreApi } from '../messaging/dmStore';
import { sameRoomCode, senderName } from '../messaging/conversations';
import type { CallChat, StoredChatMessage } from '../realtime/types';

interface Props {
  store: DmStoreApi;
  chat: CallChat;
  /** The code of the room in the call. */
  roomCode: string;
  myId: string;
}

/**
 * Feeds the stored messages of this call's room chat into the call chat panel (they are merged
 * with the live ones by client id). Renders nothing; it lives only while a signed-in person is
 * in a call, so the call screen itself never re-renders because of it.
 */
export function StoredChatBridge({ store, chat, roomCode, myId }: Props) {
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const conversation = useMemo(
    () => state.conversations.find((c) => c.kind === 'room' && sameRoomCode(c.code, roomCode)),
    [state.conversations, roomCode],
  );
  const id = conversation?.id ?? null;
  const messages = id ? state.messages[id] : undefined;

  useEffect(() => {
    if (id) void store.loadMessages(id);
  }, [store, id]);

  useEffect(() => {
    if (!conversation || !messages || !chat.addStored) return;
    const stored: StoredChatMessage[] = messages
      .filter(
        (m) =>
          m.status === undefined &&
          ((m.kind === 'text' && m.text !== null) || (m.kind === 'subtitle' && !!m.subtitle)),
      )
      .map((m) => ({
        clientId: m.clientId,
        senderId: `user:${m.senderId}`,
        senderName: senderName(conversation, m.senderId),
        isLocal: m.senderId === myId,
        text: m.text ?? '',
        ...(m.kind === 'subtitle' && m.subtitle ? { card: m.subtitle } : {}),
        at: Date.parse(m.createdAt),
      }));
    chat.addStored(stored);
  }, [chat, conversation, messages, myId]);

  return null;
}
