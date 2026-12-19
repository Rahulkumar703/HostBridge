import { SEARCH_DEBOUNCE_MS, type DmPeer } from '@hostbridge/shared';
import { useEffect, useState } from 'react';
import type { DmStoreApi } from '../../messaging/dmStore';
import { ChatIcon } from '../Icons';
import { Avatar } from './Avatar';

type Result = { kind: 'loading' } | { kind: 'done'; users: DmPeer[] } | { kind: 'error' };

/** The "People" section of the sidebar search: server results for a query of 2+ characters (debounced). */
export function PeopleResults({
  store,
  query,
  knownIds,
  onMessage,
}: {
  store: DmStoreApi;
  query: string;
  /** People who already have a conversation (shown in the list above, so hidden here). */
  knownIds: ReadonlySet<string>;
  onMessage(peer: DmPeer): void;
}) {
  const [result, setResult] = useState<Result>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setResult({ kind: 'loading' });
    const timer = setTimeout(() => {
      store.searchUsers(query).then(
        (users) => !cancelled && setResult({ kind: 'done', users }),
        () => !cancelled && setResult({ kind: 'error' }),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [store, query]);

  const users = result.kind === 'done' ? result.users.filter((u) => !knownIds.has(u.id)) : [];

  return (
    <section aria-label="People" className="mt-2">
      <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted">People</h3>
      {result.kind === 'loading' && <p className="px-2 text-sm text-muted">Searching…</p>}
      {result.kind === 'error' && (
        <p role="alert" className="alert-glass px-3 py-2 text-sm">
          Could not search right now. Check your connection, then try again.
        </p>
      )}
      {result.kind === 'done' && users.length === 0 && (
        <p className="px-2 text-sm text-muted">No people found</p>
      )}
      {users.length > 0 && (
        <ul aria-label="People results" className="grid gap-0.5">
          {users.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={() => onMessage(u)}
                aria-label={`Message ${u.displayName}`}
                className="flex w-full items-center gap-3 rounded-field px-2 py-2 text-left text-muted transition-colors hover:bg-fg/5 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
              >
                <Avatar name={u.displayName} />
                <span className="min-w-0 flex-1 truncate font-medium">{u.displayName}</span>
                <span aria-hidden className="text-accent [&_svg]:size-5">
                  <ChatIcon />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
