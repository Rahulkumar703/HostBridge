import { SEARCH_DEBOUNCE_MS, searchQuery, type DmPeer } from '@hostbridge/shared';
import { useEffect, useState } from 'react';
import type { DmStoreApi } from '../../messaging/dmStore';
import { SearchIcon } from '../Icons';
import { Avatar } from './Avatar';

type Result =
  { kind: 'idle' } | { kind: 'loading' } | { kind: 'done'; users: DmPeer[] } | { kind: 'error' };

/** Find people by the start of a name or an exact email (min 2 characters, debounced). */
export function PeopleSearch({
  store,
  initialQuery,
  disabledReason,
  onMessage,
}: {
  store: DmStoreApi;
  initialQuery: string;
  /** Opening a chat failed or is not possible: shown under the box. */
  disabledReason: string | null;
  onMessage(peer: DmPeer): void;
}) {
  const [text, setText] = useState(initialQuery);
  const [result, setResult] = useState<Result>({ kind: 'idle' });
  const q = searchQuery(text);

  useEffect(() => {
    if (!q) {
      setResult({ kind: 'idle' });
      return;
    }
    let cancelled = false;
    setResult({ kind: 'loading' });
    const timer = setTimeout(() => {
      store.searchUsers(q).then(
        (users) => !cancelled && setResult({ kind: 'done', users }),
        () => !cancelled && setResult({ kind: 'error' }),
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [store, q]);

  return (
    <section aria-label="Find people" className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-4">
      <h2 className="text-xl font-semibold">Find people</h2>
      <div className="relative">
        <span
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted [&_svg]:size-5"
        >
          <SearchIcon />
        </span>
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Search people by name or email"
          placeholder="Name, or the exact email"
          autoFocus
          className="field-glass !py-2.5 !pl-10 focus-visible:outline-2 focus-visible:outline-accent"
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
        {disabledReason && (
          <p role="alert" className="alert-glass mb-2 px-3 py-2 text-sm">
            {disabledReason}
          </p>
        )}
        {result.kind === 'idle' && (
          <p className="text-sm text-muted">Type at least 2 letters to search.</p>
        )}
        {result.kind === 'loading' && <p className="text-sm text-muted">Searching…</p>}
        {result.kind === 'error' && (
          <p role="alert" className="alert-glass px-3 py-2 text-sm">
            Could not search right now. Check your connection, then try again.
          </p>
        )}
        {result.kind === 'done' && result.users.length === 0 && (
          <p className="text-sm text-muted">
            No one found. Check the spelling, or try the exact email.
          </p>
        )}
        {result.kind === 'done' && result.users.length > 0 && (
          <ul aria-label="Search results" className="grid gap-1">
            {result.users.map((u) => (
              <li key={u.id} className="row-glass flex items-center gap-3 rounded-field px-3 py-2">
                <Avatar name={u.displayName} />
                <span className="min-w-0 flex-1 truncate font-medium">{u.displayName}</span>
                <button
                  type="button"
                  onClick={() => onMessage(u)}
                  aria-label={`Message ${u.displayName}`}
                  className="btn btn-primary btn-sm focus-visible:outline-2 focus-visible:outline-accent"
                >
                  Message
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
