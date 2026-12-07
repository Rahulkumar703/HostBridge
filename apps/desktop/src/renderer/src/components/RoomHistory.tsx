import { useCallback, useEffect, useMemo, useState } from 'react';
import type { HistoryApi, HistoryEntry } from '@hostbridge/shared';
import { Skeleton } from './ui/Skeleton';

export type RoomHistoryApi = Pick<
  HistoryApi,
  'get' | 'copy' | 'exportTxt' | 'delete' | 'getSubtitlePrefs'
>;

function timeText(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function Entry({ entry }: { entry: HistoryEntry }) {
  const answer = entry.kind === 'answer';
  return (
    <li
      data-kind={entry.kind}
      className={`grid gap-0.5 rounded-field px-3 py-2 text-sm ${
        answer ? 'border border-accent/40 bg-accent/10' : 'row-glass'
      }`}
    >
      <p className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
        <time dateTime={new Date(entry.t).toISOString()} className="tabular-nums">
          {timeText(entry.t)}
        </time>
        <span className={answer ? 'font-semibold text-accent' : 'font-semibold'}>{entry.who}</span>
        {answer && <span className="pill-glass text-accent">Answer</span>}
      </p>
      {answer && entry.q && <p className="text-xs break-words text-muted">{entry.q}</p>}
      <p className="break-words">{entry.text}</p>
    </li>
  );
}

/** The saved subtitle lines and answers of one room the user owns. Loaded only when opened. */
export default function RoomHistory({ code, api }: { code: string; api: RoomHistoryApi }) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [savingOn, setSavingOn] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    Promise.all([api.get(code), api.getSubtitlePrefs()])
      .then(([list, prefs]) => {
        if (!current) return;
        setEntries(list);
        setSavingOn(prefs.saveHistory);
      })
      .catch(() => current && setFailed('Could not load the saved history. Try again.'));
    return () => {
      current = false;
    };
  }, [api, code]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!entries || !q) return entries ?? [];
    return entries.filter((e) => `${e.who} ${e.text} ${e.q ?? ''}`.toLowerCase().includes(q));
  }, [entries, query]);

  const run = useCallback(async (action: () => Promise<void>, message: string) => {
    setBusy(true);
    setFailed(null);
    setNote(null);
    try {
      await action();
    } catch {
      setFailed(message);
    } finally {
      setBusy(false);
    }
  }, []);

  const empty = entries?.length === 0;

  return (
    <section aria-label="Room history" className="grid gap-2">
      {failed && (
        <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
          {failed}
        </p>
      )}
      {entries === null && !failed && <Skeleton label="Loading history" rows={3} rowClass="h-8" />}
      {empty && (
        <p className="text-sm text-muted">
          {savingOn
            ? 'Nothing saved yet'
            : 'Nothing saved yet. Turn on saving in Settings > Subtitles.'}
        </p>
      )}
      {entries && entries.length > 0 && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              aria-label="Search history"
              placeholder="Search"
              className="field-glass min-w-32 flex-1"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              type="button"
              disabled={busy}
              className="btn-secondary-glass px-3 py-1.5 text-sm"
              onClick={() =>
                void run(async () => {
                  const result = await api.copy(code);
                  setNote(`Copied ${result.count} entries.`);
                }, 'Could not copy the history. Try again.')
              }
            >
              Copy all
            </button>
            <button
              type="button"
              disabled={busy}
              className="btn-secondary-glass px-3 py-1.5 text-sm"
              onClick={() =>
                void run(async () => {
                  const result = await api.exportTxt(code);
                  if (result.saved) setNote(`Saved ${result.count} entries.`);
                }, 'Could not save the file. Try again.')
              }
            >
              Export .txt
            </button>
            {!confirming && (
              <button
                type="button"
                disabled={busy}
                className="btn-secondary-glass px-3 py-1.5 text-sm text-danger"
                onClick={() => setConfirming(true)}
              >
                Delete history
              </button>
            )}
          </div>
          <p className="text-xs text-muted">The exported file is not encrypted.</p>
          {confirming && (
            <div role="alertdialog" aria-label="Delete this history?" className="alert-glass p-3">
              <p className="mb-2 text-sm">Delete all saved history of this room?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="btn btn-danger px-4 py-2"
                  onClick={() =>
                    void run(async () => {
                      await api.delete(code);
                      setEntries([]);
                      setConfirming(false);
                    }, 'Could not delete the history. Try again.')
                  }
                >
                  Yes, delete
                </button>
                <button
                  type="button"
                  className="btn-secondary-glass px-4 py-2"
                  onClick={() => setConfirming(false)}
                >
                  Keep it
                </button>
              </div>
            </div>
          )}
          <p role="status" className="text-xs text-muted">
            {note}
          </p>
          {shown.length === 0 ? (
            <p className="text-sm text-muted">No matches.</p>
          ) : (
            <ul aria-label="Saved history" className="grid max-h-64 gap-1.5 overflow-y-auto">
              {shown.map((entry, i) => (
                <Entry key={`${entry.t}-${i}`} entry={entry} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
