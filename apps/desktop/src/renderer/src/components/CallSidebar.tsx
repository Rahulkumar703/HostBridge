import { useSyncExternalStore, type ReactNode } from 'react';
import type { ChatSource } from './chatSource';
import { ChatPanel } from './ChatPanel';
import { ChatIcon } from './Icons';
import { GlassPanel } from './ui/GlassPanel';
import { SegmentedTabs } from './ui/SegmentedTabs';

export type SidebarTab = 'people' | 'chat' | 'admin';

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
      className={`${showing ? 'ctl-glass-on' : 'ctl-glass'} relative h-11 w-11`}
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
  /** The people content (small video tiles). Not mounted while chat shows. */
  people: ReactNode;
  /** Host only: the room controls. The Admin tab exists only when this is given. */
  admin?: ReactNode;
  isOwner: boolean;
  /** The room code of an owner: turns on "Saved subtitles" in the chat's attach menu. */
  historyCode?: string;
  /** The room code row, shown at the top of the chat view only. */
  roomCode: ReactNode;
  /** When given, People / Chat tabs show at the top of the panel. */
  onTabChange?(tab: SidebarTab): void;
}

const GUEST_TABS = [
  { id: 'people', label: 'People' },
  { id: 'chat', label: 'Chat' },
] as const;
const HOST_TABS = [...GUEST_TABS, { id: 'admin', label: 'Admin' }] as const;

/** The one right sidebar. The header icons choose what it shows (People or Chat). */
export function CallSidebar({
  tab,
  chat,
  people,
  admin,
  isOwner,
  historyCode,
  roomCode,
  onTabChange,
}: CallSidebarProps) {
  return (
    <GlassPanel
      as="aside"
      aria-label={tab === 'chat' ? 'Chat' : tab === 'admin' ? 'Admin' : 'Participants'}
      className="flex min-h-0 w-64 shrink-0 flex-col gap-2 p-2"
    >
      {onTabChange && (
        <div className="flex shrink-0 justify-center">
          <SegmentedTabs
            label="Side panel"
            tabs={admin ? HOST_TABS : GUEST_TABS}
            value={tab}
            onChange={onTabChange}
          />
        </div>
      )}
      {tab === 'chat' ? (
        <ChatPanel
          chat={chat}
          header={roomCode}
          isOwner={isOwner}
          {...(historyCode && window.hostbridge?.history
            ? { historyCode, history: window.hostbridge.history }
            : {})}
        />
      ) : tab === 'admin' && admin ? (
        <div className="-m-1.5 flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto p-1.5 [scrollbar-width:none]">
          {admin}
        </div>
      ) : (
        <div className="-m-1.5 flex min-h-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto p-1.5 [scrollbar-width:none]">
          {people}
        </div>
      )}
    </GlassPanel>
  );
}
