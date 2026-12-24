import { useEffect, useMemo, useRef, useState } from 'react';
import type { HistoryEntry, HistorySessionSummary } from '@hostbridge/shared';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Dialog } from './ui/Dialog';
import { MeetingLinesSkeleton } from './skeletons/RoomSkeletons';
import { IconButton } from './IconButton';
import {
  CopyIcon,
  DownloadIcon,
  MicIcon,
  ScreenIcon,
  SearchIcon,
  SendIcon,
  SparkIcon,
  TrashIcon,
} from './Icons';
import type { RoomHistoryApi } from './RoomHistory';
import { AnswerQuestion } from './AnswerQuestion';
import { answersWithUnspokenQuestion } from '../subtitles/subtitleCard';
import { Markdown } from './Markdown';
import { ShareSubtitlesDialog, useShareStore } from './ShareSubtitlesDialog';

import { meetingLabel } from './MeetingPreview';

export { meetingLabel };

function timeText(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** A stable colour (0 to 3 for voices, 4 to 7 for shared screens) from the speaker's name. */
function toneOf(who: string, share: boolean): string {
  let h = 0;
  for (let i = 0; i < who.length; i++) h = (h * 31 + who.charCodeAt(i)) % 4;
  return `sub-c${share ? h + 4 : h}`;
}

function Line({
  entry,
  prev,
  showQuestion,
}: {
  entry: HistoryEntry;
  prev: HistoryEntry | undefined;
  /** The question was not spoken in the saved lines, so the answer shows it. */
  showQuestion: boolean;
}) {
  if (entry.kind === 'answer') {
    return (
      <li data-kind="answer" className="mt-2 first:mt-0">
        <article aria-label="Answer" className="answer-glass flex w-full flex-col gap-1 px-3 py-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-accent">
            <span aria-hidden className="[&_svg]:size-4">
              <SparkIcon />
            </span>
            Answer
            <time dateTime={new Date(entry.t).toISOString()} className="font-normal text-muted">
              · {timeText(entry.t)}
            </time>
          </p>
          {showQuestion && entry.q && <AnswerQuestion text={entry.q} />}
          <Markdown text={entry.text} />
          {entry.model && <p className="truncate text-xs text-muted">{entry.model}</p>}
        </article>
      </li>
    );
  }
  const share = entry.src === 'share';
  const same = prev?.kind === 'line' && prev.who === entry.who && prev.src === entry.src;
  const tone = toneOf(entry.who, share);
  return (
    <li data-kind="line" className={`flex gap-2 ${same ? '' : 'mt-2 first:mt-0'}`}>
      <span
        aria-hidden
        className={`${tone} mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-white/10 [&_svg]:size-4 ${same ? 'invisible' : ''}`}
      >
        {share ? <ScreenIcon /> : <MicIcon />}
      </span>
      <div className="min-w-0 flex-1">
        {!same && <p className={`${tone} text-xs leading-tight font-semibold`}>{entry.who}</p>}
        <p className="px-1 text-lg leading-snug break-words text-fg">
          <time dateTime={new Date(entry.t).toISOString()} className="mr-2 text-xs text-muted">
            {timeText(entry.t)}
          </time>
          {entry.text}
        </p>
      </div>
    </li>
  );
}

/** One saved meeting in a popup, styled like the live subtitle window. */
export function HistoryDialog({
  code,
  meeting,
  api,
  onClose,
  onDeleted,
}: {
  code: string;
  meeting: HistorySessionSummary;
  api: RoomHistoryApi;
  onClose(): void;
  onDeleted(): void;
}) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [query, setQuery] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sharing, setSharing] = useState(false);
  const shareStore = useShareStore();
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    api
      .get(code, meeting.session)
      .then((list) => live.current && setEntries(list))
      .catch(() => live.current && setFailed('Could not load this meeting. Try again.'));
    return () => {
      live.current = false;
    };
  }, [api, code, meeting.session]);

  const unspoken = useMemo(() => answersWithUnspokenQuestion(entries ?? []), [entries]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!entries || !q) return entries ?? [];
    return entries.filter((e) => `${e.who} ${e.text} ${e.q ?? ''}`.toLowerCase().includes(q));
  }, [entries, query]);

  const run = async (action: () => Promise<void>, message: string) => {
    setBusy(true);
    setFailed(null);
    setNote('');
    try {
      await action();
    } catch {
      setFailed(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={meetingLabel(meeting.start)} onClose={onClose}>
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative min-w-32 flex-1">
            <span className="sr-only">Search this meeting</span>
            <span
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted [&_svg]:size-4"
            >
              <SearchIcon />
            </span>
            <input
              type="search"
              placeholder="Search"
              className="field-glass w-full !pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <IconButton
            label="Copy all"
            disabled={busy || !entries?.length}
            onClick={() =>
              void run(async () => {
                const result = await api.copy(code, meeting.session);
                setNote(`Copied ${result.count} entries.`);
              }, 'Could not copy the meeting. Try again.')
            }
          >
            <CopyIcon />
          </IconButton>
          <IconButton
            label="Export .txt"
            disabled={busy || !entries?.length}
            onClick={() =>
              void run(async () => {
                const result = await api.exportTxt(code, meeting.session);
                if (result.saved) setNote(`Saved ${result.count} entries.`);
              }, 'Could not save the file. Try again.')
            }
          >
            <DownloadIcon />
          </IconButton>
          {shareStore && (
            <IconButton
              label="Share saved subtitles"
              disabled={busy || !entries?.length}
              onClick={() => setSharing(true)}
            >
              <SendIcon />
            </IconButton>
          )}
          <IconButton
            label="Delete this meeting"
            tone="danger"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            <TrashIcon />
          </IconButton>
          {confirming && (
            <ConfirmDialog
              title="Delete this meeting?"
              tone="danger"
              busy={busy}
              confirmLabel="Yes, delete this meeting"
              cancelLabel="Keep it"
              onCancel={() => setConfirming(false)}
              onConfirm={() => {
                setConfirming(false);
                void run(async () => {
                  await api.delete(code, meeting.session);
                  onDeleted();
                }, 'Could not delete the meeting. Try again.');
              }}
            >
              This meeting&apos;s saved lines are deleted from this PC.
            </ConfirmDialog>
          )}
          {sharing && shareStore && (
            <ShareSubtitlesDialog
              code={code}
              meeting={meeting}
              api={api}
              store={shareStore}
              onClose={() => setSharing(false)}
              onSent={setNote}
            />
          )}
        </div>
        <p className="text-xs text-muted">The exported file is not encrypted.</p>
        <p role="status" className="text-xs text-muted">
          {note}
        </p>
        {failed && (
          <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
            {failed}
          </p>
        )}
        {entries === null && !failed && <MeetingLinesSkeleton label="Loading meeting" />}
        {entries &&
          (shown.length === 0 ? (
            <p className="text-sm text-muted">
              {entries.length === 0 ? 'Nothing saved.' : 'No matches.'}
            </p>
          ) : (
            <ul aria-label="Meeting lines" className="sub-scroll">
              {shown.map((entry, i) => (
                <Line
                  key={`${entry.t}-${i}`}
                  entry={entry}
                  prev={shown[i - 1]}
                  showQuestion={unspoken.has(entry)}
                />
              ))}
            </ul>
          ))}
      </div>
    </Dialog>
  );
}
