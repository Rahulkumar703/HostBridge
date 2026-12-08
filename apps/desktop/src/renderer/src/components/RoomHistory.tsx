import { useCallback, useEffect, useState } from 'react';
import type { HistoryApi, HistorySessionSummary } from '@hostbridge/shared';
import { Skeleton } from './ui/Skeleton';
import { CheckIcon, CloseIcon, TrashIcon } from './Icons';
import { HistoryDialog, meetingLabel } from './HistoryDialog';

export type RoomHistoryApi = Pick<
  HistoryApi,
  'sessions' | 'get' | 'copy' | 'exportTxt' | 'delete' | 'getSubtitlePrefs'
>;

function summaryText(m: HistorySessionSummary): string {
  const lines = m.count - m.answers;
  const minutes = Math.round((m.end - m.start) / 60_000);
  const parts = [`${lines} ${lines === 1 ? 'line' : 'lines'}`];
  parts.push(`${m.answers} ${m.answers === 1 ? 'answer' : 'answers'}`);
  if (minutes >= 1) parts.push(`${minutes} min`);
  return parts.join(' · ');
}

/** The saved meetings of one room the user owns. Loaded only when opened. */
export default function RoomHistory({ code, api }: { code: string; api: RoomHistoryApi }) {
  const [meetings, setMeetings] = useState<HistorySessionSummary[] | null>(null);
  const [savingOn, setSavingOn] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<HistorySessionSummary | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    let current = true;
    Promise.all([api.sessions(code), api.getSubtitlePrefs()])
      .then(([list, prefs]) => {
        if (!current) return;
        setMeetings(list);
        setSavingOn(prefs.saveHistory);
      })
      .catch(() => current && setFailed('Could not load the saved history. Try again.'));
    return () => {
      current = false;
    };
  }, [api, code]);

  useEffect(() => load(), [load]);

  const deleteAll = async () => {
    setBusy(true);
    setFailed(null);
    try {
      await api.delete(code);
      setMeetings([]);
      setConfirming(false);
    } catch {
      setFailed('Could not delete the history. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const empty = meetings?.length === 0;

  return (
    <section aria-label="Room history" className="grid gap-2">
      {failed && (
        <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
          {failed}
        </p>
      )}
      {meetings === null && !failed && <Skeleton label="Loading history" rows={3} rowClass="h-8" />}
      {empty && (
        <p className="text-sm text-muted">
          {savingOn
            ? 'Nothing saved yet'
            : 'Nothing saved yet. Turn on saving in Settings > Subtitles.'}
        </p>
      )}
      {meetings && meetings.length > 0 && (
        <>
          <ul aria-label="Saved meetings" className="grid max-h-64 gap-1.5 overflow-y-auto">
            {meetings.map((m) => (
              <li key={m.session}>
                <button
                  type="button"
                  onClick={() => setOpen(m)}
                  className="row-glass flex w-full flex-wrap items-baseline justify-between gap-x-3 rounded-field px-3 py-2 text-left text-sm focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <span className="font-semibold">{meetingLabel(m.start)}</span>
                  <span className="text-xs text-muted">{summaryText(m)}</span>
                </button>
              </li>
            ))}
          </ul>
          {confirming ? (
            <div role="alertdialog" aria-label="Delete all history?" className="alert-glass p-3">
              <p className="mb-2 text-sm">Delete all saved history of this room?</p>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={busy}
                  className="btn btn-danger btn-sm"
                  onClick={() => void deleteAll()}
                >
                  <CheckIcon />
                  Yes, delete
                </button>
                <button
                  type="button"
                  className="btn-secondary-glass btn-sm"
                  onClick={() => setConfirming(false)}
                >
                  <CloseIcon />
                  Keep it
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              className="btn-secondary-glass btn-sm justify-self-start text-danger"
              onClick={() => setConfirming(true)}
            >
              <TrashIcon />
              Delete all history
            </button>
          )}
        </>
      )}
      {open && (
        <HistoryDialog
          code={code}
          meeting={open}
          api={api}
          onClose={() => setOpen(null)}
          onDeleted={() => {
            setOpen(null);
            setMeetings((list) => (list ?? []).filter((m) => m.session !== open.session));
          }}
        />
      )}
    </section>
  );
}
