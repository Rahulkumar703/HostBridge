import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  SEARCH_DEBOUNCE_MS,
  formatRoomCode,
  type AnyConversation,
  type DmPeer,
} from '@hostbridge/shared';
import type { DmStoreApi } from '../messaging/dmStore';
import { visibleConversations } from '../messaging/conversations';
import { Avatar } from './messaging/Avatar';
import { CheckIcon, CloseIcon, SearchIcon } from './Icons';

/** A place a message can go: an existing chat, or a person found by search (chat opened on send). */
export type Target =
  | { key: string; name: string; kind: 'chat'; conversation: AnyConversation }
  | { key: string; name: string; kind: 'person'; peer: DmPeer };

const MIN_QUERY = 2;

/** Pause between messages to one chat (tests pass 0). */
export const wait = (ms: number) =>
  ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve();

function chatTarget(c: AnyConversation): Target {
  const name = c.kind === 'room' ? `Room ${formatRoomCode(c.code)}` : c.peer.displayName;
  return { key: c.id, name, kind: 'chat', conversation: c };
}

/** The chat to send into; a person found by search gets their chat opened first. */
export function targetConversation(store: DmStoreApi, target: Target): Promise<AnyConversation> {
  return target.kind === 'chat' ? Promise.resolve(target.conversation) : store.open(target.peer);
}

/** "Sent to A, B. Could not send to C. They stay selected, so you can try again." */
export function sendSummary(sent: readonly string[], failed: readonly Target[]): string {
  const parts: string[] = [];
  if (sent.length > 0) parts.push(`Sent to ${sent.join(', ')}.`);
  if (failed.length > 0)
    parts.push(
      `Could not send to ${failed.map((t) => t.name).join(', ')}. They stay selected, so you can try again.`,
    );
  return parts.join(' ');
}

function Row({
  target,
  selected,
  onToggle,
}: {
  target: Target;
  selected: boolean;
  onToggle(): void;
}) {
  return (
    <li>
      <button
        type="button"
        role="checkbox"
        aria-checked={selected}
        onClick={onToggle}
        className="flex w-full items-center gap-3 rounded-field px-2 py-2 text-left transition-colors hover:bg-fg/5 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Avatar name={target.name} size="sm" />
        <span className="min-w-0 flex-1 truncate font-medium">{target.name}</span>
        <span
          aria-hidden
          className={`grid size-5 shrink-0 place-items-center rounded-full border border-line ${selected ? 'bg-accent text-accent-ink' : ''}`}
        >
          {selected && <CheckIcon />}
        </span>
      </button>
    </li>
  );
}

/**
 * The shared "send to" picker (Share subtitles, Forward messages): a global search box, existing
 * chats first, people found by search, and the picked targets as removable chips. The parent owns
 * `picked` (it keeps failed targets selected after a send) and the sending itself.
 */
export function ChatTargetPicker({
  store,
  picked,
  onChange,
  disabled = false,
}: {
  store: DmStoreApi;
  picked: ReadonlyMap<string, Target>;
  onChange(next: Map<string, Target>): void;
  disabled?: boolean;
}) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<
    { kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; users: DmPeer[] } | { kind: 'error' }
  >({ kind: 'idle' });
  const state = useSyncExternalStore(store.subscribe, store.getState);

  const q = query.trim();
  const searching = q.length >= MIN_QUERY;

  useEffect(() => {
    if (!searching) {
      setPeople({ kind: 'idle' });
      return;
    }
    let cancelled = false;
    setPeople({ kind: 'loading' });
    const timer = setTimeout(() => {
      store.searchUsers(q).then(
        (users) => !cancelled && setPeople({ kind: 'done', users }),
        () => !cancelled && setPeople({ kind: 'error' }),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [store, q, searching]);

  const chats = useMemo(() => {
    const lower = q.toLowerCase();
    return visibleConversations(state.conversations)
      .map(chatTarget)
      .filter((t) => {
        if (!searching) return true;
        const c = (t as Extract<Target, { kind: 'chat' }>).conversation;
        const hay = c.kind === 'room' ? `${t.name} ${c.code} ${c.title}` : t.name;
        return hay.toLowerCase().includes(lower);
      });
  }, [state.conversations, q, searching]);

  const knownPeers = useMemo(
    () => new Set(state.conversations.flatMap((c) => (c.kind === 'room' ? [] : [c.peer.id]))),
    [state.conversations],
  );
  const found: Target[] =
    people.kind === 'done'
      ? people.users
          .filter((u) => !knownPeers.has(u.id))
          .map((u) => ({ key: `user:${u.id}`, name: u.displayName, kind: 'person', peer: u }))
      : [];

  const toggle = (target: Target) => {
    const next = new Map(picked);
    if (!next.delete(target.key)) next.set(target.key, target);
    onChange(next);
  };

  return (
    <>
      <label className="relative block">
        <span className="sr-only">Search chats and people</span>
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted [&_svg]:size-4"
        >
          <SearchIcon />
        </span>
        <input
          type="search"
          placeholder="Search chats and people"
          className="field-glass w-full !pl-9"
          value={query}
          disabled={disabled}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>

      {picked.size > 0 && (
        <ul aria-label="Selected" className="flex flex-wrap gap-1.5">
          {[...picked.values()].map((t) => (
            <li key={t.key}>
              <button
                type="button"
                aria-label={`Remove ${t.name}`}
                disabled={disabled}
                onClick={() => toggle(t)}
                className="pill-glass gap-1 focus-visible:outline-2 focus-visible:outline-accent"
              >
                {t.name}
                <span aria-hidden className="[&_svg]:size-3">
                  <CloseIcon />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid max-h-64 gap-2 overflow-y-auto">
        {chats.length > 0 && (
          <section aria-label="Chats">
            <h3 className="px-2 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">
              Chats
            </h3>
            <ul aria-label="Chat results" className="grid gap-0.5">
              {chats.map((t) => (
                <Row
                  key={t.key}
                  target={t}
                  selected={picked.has(t.key)}
                  onToggle={() => toggle(t)}
                />
              ))}
            </ul>
          </section>
        )}
        {searching && (
          <section aria-label="People">
            <h3 className="px-2 pb-1 text-xs font-semibold tracking-wide text-muted uppercase">
              People
            </h3>
            {people.kind === 'loading' && <p className="px-2 text-sm text-muted">Searching…</p>}
            {people.kind === 'error' && (
              <p role="alert" className="alert-glass px-3 py-2 text-sm">
                Could not search right now. Check your connection, then try again.
              </p>
            )}
            {people.kind === 'done' && found.length === 0 && (
              <p className="px-2 text-sm text-muted">No new people found</p>
            )}
            {found.length > 0 && (
              <ul aria-label="People results" className="grid gap-0.5">
                {found.map((t) => (
                  <Row
                    key={t.key}
                    target={t}
                    selected={picked.has(t.key)}
                    onToggle={() => toggle(t)}
                  />
                ))}
              </ul>
            )}
          </section>
        )}
        {!searching && chats.length === 0 && (
          <p className="px-2 text-sm text-muted">
            No chats yet. Type 2 or more letters to find people.
          </p>
        )}
      </div>
    </>
  );
}
