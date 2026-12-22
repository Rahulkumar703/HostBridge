import { useCallback, useEffect, useState } from 'react';
import type { HistoryApi, HistorySessionSummary } from '@hostbridge/shared';
import { MeetingListSkeleton } from './skeletons/RoomSkeletons';
import { TrashIcon } from './Icons';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { HistoryDialog } from './HistoryDialog';
import { MeetingPreview } from './MeetingPreview';
import { ShareButton, ShareSubtitlesDialog, useShareStore } from './ShareSubtitlesDialog';

export type RoomHistoryApi = Pick<
  HistoryApi,
  'sessions' | 'get' | 'copy' | 'exportTxt' | 'delete' | 'getSubtitlePrefs'
>;

/** The saved meetings of one room the user owns. Loaded only when opened. */
export default function RoomHistory({ code, api }: { code: string; api: RoomHistoryApi }) {
  const [meetings, setMeetings] = useState<HistorySessionSummary[] | null>(null);
  const [savingOn, setSavingOn] = useState(true);
  const [failed, setFailed] = useState<string | null>(null);
  const [open, setOpen] = useState<HistorySessionSummary | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState<HistorySessionSummary | null>(null);
  const shareStore = useShareStore();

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
      {meetings === null && !failed && <MeetingListSkeleton label="Loading history" />}
      {empty && (
        <p className="text-sm text-muted">
          {savingOn
            ? 'Nothing saved yet'
            : 'Nothing saved yet. Turn on saving in Settings > Subtitles.'}
        </p>
      )}
      {meetings && meetings.length > 0 && (
        <>
          <ul
            aria-label="Saved meetings"
            className="grid max-h-64 gap-1.5 overflow-x-hidden overflow-y-auto"
          >
            {meetings.map((m) => (
              <li key={m.session} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(m)}
                  className="row-glass block min-w-0 flex-1 rounded-field px-3 py-2 text-left transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
                >
                  <MeetingPreview code={code} meeting={m} api={api} />
                </button>
                <ShareButton onClick={() => setSharing(m)} />
              </li>
            ))}
          </ul>
          <button
            type="button"
            disabled={busy}
            className="btn-secondary-glass btn-sm justify-self-start text-danger"
            onClick={() => setConfirming(true)}
          >
            <TrashIcon />
            Delete all history
          </button>
          {confirming && (
            <ConfirmDialog
              title="Delete all history?"
              tone="danger"
              busy={busy}
              confirmLabel="Yes, delete"
              cancelLabel="Keep it"
              onCancel={() => setConfirming(false)}
              onConfirm={() => void deleteAll()}
            >
              Delete all saved history of this room?
            </ConfirmDialog>
          )}
        </>
      )}
      {sharing && shareStore && (
        <ShareSubtitlesDialog
          code={code}
          meeting={sharing}
          api={api}
          store={shareStore}
          onClose={() => setSharing(null)}
        />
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
