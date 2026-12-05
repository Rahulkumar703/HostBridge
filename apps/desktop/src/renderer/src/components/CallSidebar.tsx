import { useSyncExternalStore, type ReactNode } from 'react';
import type { ChatSource } from './chatSource';
import { ChatPanel } from './ChatPanel';
import { ChatIcon } from './Icons';

export type SidebarTab = 'people' | 'chat';

/** The unread count as shown on the badge ('9+' at most). */
export function unreadLabel(unread: number): string {
  return unread > 9 ? '9+' : String(unread);
}

/** The header chat icon with its unread badge. It subscribes itself, so the call never re-renders. */
export function ChatToggle({
  chat,
  showing,
  onClick,
}: {
  chat: ChatSource;
  showing: boolean;
  onClick(): void;
}) {
  const unread = useSyncExternalStore(chat.subscribe, () => chat.getSnapshot().unread);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={showing}
      aria-label={unread > 0 ? `Chat, ${unread} unread` : 'Chat'}
      title={showing ? 'Hide chat' : 'Show chat'}
      className={`ctl relative h-11 w-11 ${showing ? 'ctl-on' : ''}`}
    >
      <ChatIcon />
      {unread > 0 && (
        <span
          aria-hidden
          className="absolute -top-1 -right-1 grid min-w-5 place-items-center rounded-full bg-danger px-1 text-xs font-semibold text-bg"
        >
          {unreadLabel(unread)}
        </span>
      )}
    </button>
  );
}

interface CallSidebarProps {
  tab: SidebarTab;
  chat: ChatSource;
  locked: boolean;
  /** The people content (small video tiles). Not mounted while chat shows. */
  people: ReactNode;
  /** The owner's room switches, at the top of the people view (null for everyone else). */
  controls: ReactNode;
  isOwner: boolean;
  /** The room code row, shown at the top of the chat view only. */
  roomCode: ReactNode;
}

/** The one right sidebar. The header icons choose what it shows (People or Chat). */
export function CallSidebar({
  tab,
  chat,
  locked,
  people,
  controls,
  isOwner,
  roomCode,
}: CallSidebarProps) {
  return (
    <aside
      aria-label={tab === 'chat' ? 'Chat' : 'Participants'}
      className="flex min-h-0 w-64 shrink-0 flex-col gap-2 pb-20"
    >
      {tab === 'chat' ? (
        <ChatPanel chat={chat} locked={locked} header={roomCode} isOwner={isOwner} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto [scrollbar-width:none]">
          {controls}
          {people}
        </div>
      )}
    </aside>
  );
}
