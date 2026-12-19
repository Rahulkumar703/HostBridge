import {
  callInviteState,
  listTime,
  unreadLabel,
  type Conversation,
  type DmMessage,
} from '@hostbridge/shared';
import { PhoneIcon } from '../Icons';
import { Avatar, CountBadge } from './Avatar';

function preview(message: DmMessage | null, myId: string): { text: string; call: boolean } {
  if (!message) return { text: 'No messages yet', call: false };
  if (message.kind === 'call_invite') {
    const video = message.callMedia === 'video';
    const missed = callInviteState(message, Date.now()) === 'missed';
    const kind = video ? 'Video call' : 'Voice call';
    return {
      text:
        missed && message.senderId !== myId ? (video ? 'Missed video call' : 'Missed call') : kind,
      call: true,
    };
  }
  const text = (message.senderId === myId ? 'You: ' : '') + (message.text ?? '');
  return { text, call: false };
}

interface Props {
  conversations: readonly Conversation[];
  selectedId: string | null;
  myId: string;
  onSelect(id: string): void;
}

export function ConversationList({ conversations, selectedId, myId, onSelect }: Props) {
  const now = new Date();
  return (
    <ul aria-label="Conversations" className="grid gap-0.5">
      {conversations.map((c) => {
        const p = preview(c.lastMessage, myId);
        const unread = unreadLabel(c.unread);
        const selected = c.id === selectedId;
        return (
          <li key={c.id}>
            <button
              type="button"
              onClick={() => onSelect(c.id)}
              aria-current={selected ? 'true' : undefined}
              aria-label={`${c.peer.displayName}${unread ? `, ${unread} unread` : ''}`}
              className={`flex w-full items-center gap-3 rounded-field px-2 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent ${selected ? 'row-glass text-fg' : 'text-muted hover:bg-fg/5 hover:text-fg'}`}
            >
              <Avatar name={c.peer.displayName} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span
                    className={`truncate ${c.unread > 0 ? 'font-bold text-fg' : 'font-medium'}`}
                  >
                    {c.peer.displayName}
                  </span>
                  <span className="shrink-0 text-xs">{listTime(c.lastMessageAt, now)}</span>
                </span>
                <span className="flex items-center gap-1.5 text-sm">
                  {p.call && (
                    <span className="[&_svg]:size-4">
                      <PhoneIcon />
                    </span>
                  )}
                  <span className="truncate">{p.text}</span>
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
