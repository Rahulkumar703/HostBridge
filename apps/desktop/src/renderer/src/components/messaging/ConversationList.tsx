import {
  callCardState,
  callTitle,
  listTime,
  roomTitle,
  unreadLabel,
  type AnyConversation,
  type DmMessage,
} from '@hostbridge/shared';
import { senderName } from '../../messaging/conversations';
import { PhoneIcon } from '../Icons';
import { Avatar, AvatarStack, CountBadge } from './Avatar';

function preview(c: AnyConversation, myId: string): { text: string; call: boolean } {
  const message: DmMessage | null = c.lastMessage;
  if (!message) return { text: 'No messages yet', call: false };
  if (message.deleted) return { text: 'This message was deleted', call: false };
  if (message.kind === 'call_invite') {
    const state = callCardState(message, Date.now());
    const missed = state === 'missed' && message.senderId !== myId;
    return { text: callTitle(message.callMedia, missed ? 'missed' : state), call: true };
  }
  const who =
    message.senderId === myId
      ? 'You: '
      : c.kind === 'room'
        ? `${senderName(c, message.senderId)}: `
        : '';
  return { text: who + (message.text ?? ''), call: false };
}

interface Props {
  conversations: readonly AnyConversation[];
  selectedId: string | null;
  myId: string;
  onSelect(id: string): void;
}

export function ConversationList({ conversations, selectedId, myId, onSelect }: Props) {
  const now = new Date();
  return (
    <ul aria-label="Conversations" className="grid min-w-0 grid-cols-1 gap-0.5">
      {conversations.map((c) => {
        const p = preview(c, myId);
        const name = c.kind === 'room' ? roomTitle(c) : c.peer.displayName;
        const unread = unreadLabel(c.unread);
        const selected = c.id === selectedId;
        return (
          <li key={c.id} className="min-w-0">
            <button
              type="button"
              onClick={() => onSelect(c.id)}
              aria-current={selected ? 'true' : undefined}
              aria-label={`${name}${unread ? `, ${unread} unread` : ''}`}
              className={`flex w-full min-w-0 items-center gap-3 rounded-field px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent ${selected ? 'row-glass text-fg' : 'text-muted hover:bg-fg/5 hover:text-fg'}`}
            >
              {c.kind === 'room' ? (
                <AvatarStack names={c.members.map((m) => m.displayName)} />
              ) : (
                <Avatar name={c.peer.displayName} />
              )}
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span
                    className={`truncate ${c.unread > 0 ? 'font-bold text-fg' : 'font-medium'}`}
                  >
                    {name}
                  </span>
                  <span className="shrink-0 text-xs">{listTime(c.lastMessageAt, now)}</span>
                </span>
                <span className="flex min-w-0 items-center gap-1.5 text-sm">
                  {p.call && (
                    <span className="[&_svg]:size-4">
                      <PhoneIcon />
                    </span>
                  )}
                  <span className="min-w-0 truncate">{p.text}</span>
                </span>
              </span>
              <CountBadge label={unread} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
