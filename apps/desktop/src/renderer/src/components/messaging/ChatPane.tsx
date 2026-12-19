import {
  CHAT_MAX_TEXT,
  lastIncomingId,
  plainRoomCode,
  roomTitle,
  type AnyConversation,
  type DirectConversation,
  type DmCallMedia,
} from '@hostbridge/shared';
import { senderName } from '../../messaging/conversations';
import { useEffect } from 'react';
import type { DmState, DmStoreApi } from '../../messaging/dmStore';
import { BackIcon, CameraIcon, PhoneIcon } from '../Icons';
import { Avatar, AvatarStack } from './Avatar';
import { Composer } from './Composer';
import { MessageList } from './MessageList';

interface Props {
  store: DmStoreApi;
  state: DmState;
  conversation: AnyConversation;
  myId: string;
  myName: string;
  /** A call is being set up: the call buttons wait. */
  callsDisabled: boolean;
  onBack(): void;
  onCall(conversation: DirectConversation, media: DmCallMedia): void;
  onJoin(roomCode: string, media: DmCallMedia): void;
}

/** The open conversation: header with call buttons, messages, composer. */
export function ChatPane({ store, state, conversation, myId, myName, ...rest }: Props) {
  const id = conversation.id;
  const messages = state.messages[id];
  const room = conversation.kind === 'room' ? conversation : null;
  const direct = conversation.kind === 'room' ? null : conversation;
  const peer = room ? roomTitle(room) : (direct?.peer.displayName ?? '');

  useEffect(() => {
    store.setActive(id);
    void store.loadMessages(id);
    return () => store.setActive(null);
  }, [store, id]);

  // Reading: the newest message from the other person is marked read while this chat is open.
  const newestIncoming = messages ? lastIncomingId(messages, myId) : null;
  useEffect(() => {
    if (newestIncoming && conversation.unread > 0) store.markRead(id, newestIncoming);
  }, [store, id, newestIncoming, conversation.unread]);

  return (
    <section
      aria-label={room ? peer : `Conversation with ${peer}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-line px-3 py-2">
        <button
          type="button"
          onClick={rest.onBack}
          aria-label="Back to conversations"
          title="Back to conversations"
          className="ctl-glass !h-9 !w-9 focus-visible:outline-2 focus-visible:outline-accent min-[860px]:hidden [&_svg]:size-5"
        >
          <BackIcon />
        </button>
        {room ? (
          <AvatarStack names={room.members.map((m) => m.displayName)} size="sm" />
        ) : (
          <Avatar name={peer} size="sm" />
        )}
        <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{peer}</h2>
        {room && (
          <button
            type="button"
            disabled={rest.callsDisabled}
            onClick={() => rest.onJoin(plainRoomCode(room.code), 'voice')}
            aria-label={`Join call in ${peer}`}
            className="btn btn-primary btn-sm focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-5"
          >
            <PhoneIcon />
            Join call
          </button>
        )}
        {direct && (
          <button
            type="button"
            disabled={rest.callsDisabled}
            onClick={() => rest.onCall(direct, 'voice')}
            aria-label={`Start voice call with ${peer}`}
            title="Start voice call"
            className="ctl-glass !h-9 !w-9 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-5"
          >
            <PhoneIcon />
          </button>
        )}
        {direct && (
          <button
            type="button"
            disabled={rest.callsDisabled}
            onClick={() => rest.onCall(direct, 'video')}
            aria-label={`Start video call with ${peer}`}
            title="Start video call"
            className="ctl-glass !h-9 !w-9 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-5"
          >
            <CameraIcon />
          </button>
        )}
      </header>
      {state.error && (
        <p role="alert" className="alert-glass mx-3 mt-2 px-3 py-2 text-sm">
          {state.error === 'unreachable'
            ? 'Cannot reach the HostBridge service. Messages will update when it is back.'
            : 'Something went wrong loading messages. We will try again.'}
        </p>
      )}
      <MessageList
        messages={messages ?? []}
        myId={myId}
        myName={myName}
        peerName={peer}
        nameOf={room ? (senderId) => senderName(room, senderId) : undefined}
        hasOlder={state.hasOlder[id] ?? false}
        callsDisabled={rest.callsDisabled}
        onLoadOlder={() => void store.loadOlder(id)}
        onRetry={(clientId) => store.retry(conversation, clientId)}
        onJoin={rest.onJoin}
        onCallBack={(media) => {
          if (direct) rest.onCall(direct, media);
          else rest.onJoin(plainRoomCode(room?.code ?? ''), media);
        }}
      />
      <Composer
        name={peer}
        {...(room ? { max: CHAT_MAX_TEXT } : {})}
        onSend={(text) => store.send(conversation, text)}
      />
    </section>
  );
}
