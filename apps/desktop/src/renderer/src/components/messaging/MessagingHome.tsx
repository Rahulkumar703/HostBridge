import {
  plainRoomCode,
  roomTitle,
  searchQuery,
  unreadLabel,
  type DirectConversation,
  type DmCallMedia,
  type DmPeer,
} from '@hostbridge/shared';
import { totalUnreadAny } from '../../messaging/conversations';
import { useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { DmStoreApi } from '../../messaging/dmStore';
import { ChatIcon, GearIcon, SearchIcon, UsersIcon } from '../Icons';
import { ChatPane } from './ChatPane';
import { ConversationList } from './ConversationList';
import { CountBadge } from './Avatar';
import { PeopleResults } from './PeopleResults';
import { RecentRooms } from './RecentRooms';

type View = 'dm' | 'rooms';

interface Props {
  store: DmStoreApi;
  myId: string;
  myName: string;
  /** The screen shown first (the rail switches). Default: direct messages. */
  initialView?: View;
  /** The rooms screen (create room, join by code, my rooms). */
  rooms: ReactNode;
  callsDisabled: boolean;
  onCall(conversation: DirectConversation, media: DmCallMedia): void;
  onJoin(roomCode: string, media: DmCallMedia): void;
  onOpenSettings(): void;
}

function RailButton({
  label,
  active,
  onClick,
  badge,
  children,
}: {
  label: string;
  active?: boolean;
  onClick(): void;
  badge?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={badge ? `${label}, ${badge} unread` : label}
      aria-current={active ? 'page' : undefined}
      title={label}
      className={`relative !h-11 !w-11 shrink-0 focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-5 ${active ? 'ctl-glass-on' : 'ctl-glass text-muted hover:text-fg'}`}
    >
      {children}
      {badge && (
        <span className="absolute -right-1.5 -top-1.5">
          <CountBadge label={badge} />
        </span>
      )}
    </button>
  );
}

/** Discord-style home for a signed-in person: rail, conversation list, and the open conversation. */
export function MessagingHome(props: Props) {
  const { store, myId, myName } = props;
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const [view, setView] = useState<View>(props.initialView ?? 'dm');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [openError, setOpenError] = useState<string | null>(null);

  const unread = unreadLabel(totalUnreadAny(state.conversations));
  const needle = filter.trim().toLowerCase();
  const shown = needle
    ? state.conversations.filter(
        (c) =>
          (c.kind === 'room' ? roomTitle(c) : c.peer.displayName).toLowerCase().includes(needle) ||
          (c.lastMessage?.text ?? '').toLowerCase().includes(needle),
      )
    : state.conversations;
  const peopleQuery = searchQuery(filter);
  const knownIds = useMemo(
    () => new Set(state.conversations.flatMap((c) => (c.kind === 'room' ? [] : [c.peer.id]))),
    [state.conversations],
  );
  const selected = state.conversations.find((c) => c.id === selectedId) ?? null;

  async function message(peer: DmPeer) {
    try {
      const conversation = await store.open(peer);
      setOpenError(null);
      setSelectedId(conversation.id);
      setFilter('');
    } catch {
      setOpenError('Could not open the conversation. Check your connection, then try again.');
    }
  }

  return (
    <div className="glass-nav flex min-h-0 flex-1 overflow-hidden rounded-card border border-line">
      <nav
        aria-label="Main"
        className="flex w-16 shrink-0 flex-col items-center gap-2 border-r border-line py-3"
      >
        <RailButton
          label="Direct Messages"
          active={view === 'dm'}
          badge={unread}
          onClick={() => setView('dm')}
        >
          <ChatIcon />
        </RailButton>
        <RailButton label="Rooms" active={view === 'rooms'} onClick={() => setView('rooms')}>
          <UsersIcon />
        </RailButton>
        <span className="flex-1" />
        <RailButton label="Settings" onClick={props.onOpenSettings}>
          <GearIcon />
        </RailButton>
      </nav>

      {view === 'dm' && (
        <>
          <aside
            aria-label="Conversations"
            className={`min-h-0 w-full flex-col gap-2 p-3 min-[860px]:flex min-[860px]:w-72 min-[860px]:shrink-0 min-[860px]:border-r min-[860px]:border-line ${selected ? 'hidden' : 'flex'}`}
          >
            <div className="relative">
              <span
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted [&_svg]:size-4"
              >
                <SearchIcon />
              </span>
              <input
                type="search"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                aria-label="Find or start a conversation"
                placeholder="Find or start a conversation"
                className="field-glass !py-2 !pl-9 text-sm focus-visible:outline-2 focus-visible:outline-accent"
              />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden [scrollbar-width:thin]">
              {state.error && (
                <p role="alert" className="alert-glass mb-2 px-3 py-2 text-sm">
                  {state.error === 'unreachable'
                    ? 'Cannot reach the HostBridge service. Retrying.'
                    : 'Something went wrong. Retrying.'}
                </p>
              )}
              {!state.loaded && <p className="px-2 text-sm text-muted">Loading conversations…</p>}
              {openError && (
                <p role="alert" className="alert-glass mb-2 px-3 py-2 text-sm">
                  {openError}
                </p>
              )}
              {state.loaded && state.conversations.length === 0 && !state.error && !needle && (
                <p className="px-2 text-sm text-muted">
                  No conversations yet. Search for a name above to start one.
                </p>
              )}
              {state.loaded && needle && shown.length === 0 && (
                <p className="px-2 text-sm text-muted">No conversations match</p>
              )}
              {shown.length > 0 && (
                <ConversationList
                  conversations={shown}
                  selectedId={selectedId}
                  myId={myId}
                  online={state.online}
                  receipts={state.receipts}
                  onSelect={setSelectedId}
                />
              )}
              {peopleQuery && (
                <PeopleResults
                  store={store}
                  query={peopleQuery}
                  knownIds={knownIds}
                  onMessage={(peer) => void message(peer)}
                />
              )}
            </div>
          </aside>
          {selected ? (
            <ChatPane
              key={selected.id}
              store={store}
              state={state}
              conversation={selected}
              myId={myId}
              myName={myName}
              callsDisabled={props.callsDisabled}
              onBack={() => setSelectedId(null)}
              onCall={props.onCall}
              onJoin={props.onJoin}
            />
          ) : (
            <div className="hidden min-w-0 flex-1 place-items-center p-6 text-center text-muted min-[860px]:grid">
              <p>Pick a conversation, or find someone to talk to.</p>
            </div>
          )}
        </>
      )}

      {view === 'rooms' && (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto p-4 [scrollbar-width:none]">
          {props.rooms}
          <RecentRooms
            store={store}
            disabled={props.callsDisabled}
            onJoin={(code) => props.onJoin(plainRoomCode(code), 'video')}
          />
        </div>
      )}
    </div>
  );
}
