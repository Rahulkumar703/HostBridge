import {
  CHAT_MAX_TEXT,
  lastIncomingId,
  plainRoomCode,
  roomTitle,
  type AnyConversation,
  type DirectConversation,
  type DmCallMedia,
  type LocalMessage,
  type SubtitleCard,
} from '@hostbridge/shared';
import { senderName } from '../../messaging/conversations';
import { directCallCodes } from '../../messaging/directCall';
import { useEffect, useMemo, useState } from 'react';
import { useWindowShown } from '../../hooks/useWindowShown';
import type { DmState, DmStoreApi } from '../../messaging/dmStore';
import { BackIcon, CameraIcon, PhoneIcon } from '../Icons';
import { Avatar, AvatarStack } from './Avatar';
import { Composer } from './Composer';
import { DeleteMessagesDialog } from './DeleteMessagesDialog';
import { ForwardDialog } from './ForwardDialog';
import { MessageList, type MessageActions } from './MessageList';
import { SelectionBar } from './SelectionBar';
import { canDeleteForEveryone, copyableText, forwardBlock } from './messageActions';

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

/** "Online" or "Offline" for a person, "2 online" for a room; empty while not known. */
function presenceText(
  online: ReadonlySet<string> | null,
  conversation: AnyConversation,
  myId: string,
): string {
  if (!online) return '';
  if (conversation.kind !== 'room') return online.has(conversation.peer.id) ? 'Online' : 'Offline';
  const count = conversation.members.filter((m) => m.id !== myId && online.has(m.id)).length;
  return count > 0 ? `${count} online` : 'Nobody else online';
}

/** The open conversation: header with call buttons, messages, composer. */
export function ChatPane({ store, state, conversation, myId, myName, ...rest }: Props) {
  const id = conversation.id;
  const messages = state.messages[id];
  const room = conversation.kind === 'room' ? conversation : null;
  const direct = conversation.kind === 'room' ? null : conversation;
  const peer = room ? roomTitle(room) : (direct?.peer.displayName ?? '');
  const isOnline = direct ? state.online?.has(direct.peer.id) : undefined;
  const presence = presenceText(state.online, conversation, myId);

  // Select mode, and the two popups it opens. They belong to this pane, not to the store.
  const [picking, setPicking] = useState<ReadonlySet<string> | null>(null);
  const [forwarding, setForwarding] = useState<LocalMessage[] | null>(null);
  const [removing, setRemoving] = useState<LocalMessage[] | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    setPicking(null);
    setForwarding(null);
    setRemoving(null);
    setNote('');
  }, [id]);

  const chosen = useMemo(
    () => (picking && messages ? messages.filter((m) => picking.has(m.id)) : []),
    [picking, messages],
  );
  const toggle = (messageId: string) =>
    setPicking((current) => {
      const next = new Set(current);
      if (!next.delete(messageId)) next.add(messageId);
      return next;
    });
  const actions = useMemo<MessageActions>(
    () => ({
      onSelect: (m) => setPicking(new Set([m.id])),
      onCopy: (m) => {
        const text = copyableText(m);
        if (!text) return;
        window.hostbridge.copySubtitleText(text).then(
          () => setNote('Copied'),
          () => setNote('Could not copy'),
        );
      },
      onForward: (m) => setForwarding([m]),
      onDelete: (m) => setRemoving([m]),
    }),
    [],
  );

  useEffect(() => {
    store.setActive(id);
    void store.loadMessages(id);
    return () => store.setActive(null);
  }, [store, id]);

  // The clip: saved captions of this room, or of the calls with this person.
  const captions = {
    codes: room
      ? [plainRoomCode(room.code)]
      : directCallCodes({ conversations: [conversation], messages: state.messages }),
    api: window.hostbridge?.history,
    send: async (text: string) => {
      if (!(await store.sendText(conversation, text))) throw new Error('Not sent');
    },
    ...(direct ? { sendCard: (card: SubtitleCard) => store.sendCard(direct, card) } : {}),
  };

  // Reading: the newest message from the other person is marked read while this chat is on screen
  // (they see golden ticks, so a hidden window must not count).
  const shown = useWindowShown();
  const newestIncoming = messages ? lastIncomingId(messages, myId) : null;
  useEffect(() => {
    if (shown && newestIncoming && conversation.unread > 0) store.markRead(id, newestIncoming);
  }, [store, id, shown, newestIncoming, conversation.unread]);

  return (
    <section
      aria-label={room ? peer : `Conversation with ${peer}`}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      onKeyDown={(event) => {
        // Escape leaves select mode (a menu or popup that is open took the key first).
        if (event.key === 'Escape' && picking && !event.defaultPrevented) {
          event.preventDefault();
          setPicking(null);
        }
      }}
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
          <Avatar name={peer} size="sm" online={isOnline} />
        )}
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-lg leading-tight font-semibold">{peer}</h2>
          {presence && <p className="truncate text-xs text-muted">{presence}</p>}
        </div>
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
      {picking && (
        <SelectionBar
          count={chosen.length}
          forwardBlock={chosen.map(forwardBlock).find((b) => b !== null) ?? null}
          onForward={() => setForwarding(chosen)}
          onDelete={() => setRemoving(chosen)}
          onCancel={() => setPicking(null)}
        />
      )}
      <p aria-live="polite" className="sr-only">
        {note}
      </p>
      <MessageList
        actions={actions}
        {...(picking ? { selection: { selected: picking, onToggle: toggle } } : {})}
        messages={messages ?? []}
        myId={myId}
        myName={myName}
        peerName={peer}
        nameOf={room ? (senderId) => senderName(room, senderId) : undefined}
        receipt={state.receipts?.[id] ?? null}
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
        captions={captions}
        onSend={(text) => store.send(conversation, text)}
      />
      {forwarding && (
        <ForwardDialog
          store={store}
          messages={forwarding}
          onClose={() => setForwarding(null)}
          onAllSent={() => setPicking(null)}
        />
      )}
      {removing && (
        <DeleteMessagesDialog
          count={removing.length}
          everyoneAllowed={removing.every((m) => canDeleteForEveryone(m, myId))}
          onClose={() => setRemoving(null)}
          onForMe={() => {
            store.hideMessages(
              id,
              removing.map((m) => m.id),
            );
            setRemoving(null);
            setPicking(null);
          }}
          onForEveryone={async () => {
            for (const m of removing) {
              if (!(await store.deleteForEveryone(conversation, m.id))) return false;
            }
            setRemoving(null);
            setPicking(null);
            return true;
          }}
        />
      )}
    </section>
  );
}
