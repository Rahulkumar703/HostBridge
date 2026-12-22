import { useEffect, useState } from 'react';
import type { HistoryApi, HistoryEntry, HistorySessionSummary } from '@hostbridge/shared';

/** "Tue 8 Dec · 8:29 PM", in the user's locale. */
export function meetingLabel(start: number): string {
  const d = new Date(start);
  const day = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `${day} · ${time}`;
}

/** "2 lines · 1 answer · 10 min". */
export function summaryText(m: HistorySessionSummary): string {
  const lines = m.count - m.answers;
  const minutes = Math.round((m.end - m.start) / 60_000);
  const parts = [`${lines} ${lines === 1 ? 'line' : 'lines'}`];
  parts.push(`${m.answers} ${m.answers === 1 ? 'answer' : 'answers'}`);
  if (minutes >= 1) parts.push(`${minutes} min`);
  return parts.join(' · ');
}

/** The first spoken lines as "Speaker: text" (answers are skipped). */
export function previewLines(entries: readonly HistoryEntry[], max = 3): string[] {
  return entries
    .filter((e) => e.kind === 'line')
    .slice(0, max)
    .map((e) => `${e.who}: ${e.text}`);
}

export type MeetingPreviewApi = Pick<HistoryApi, 'get'>;

/**
 * Date, counts, a badge when answers exist and the first lines of one saved meeting. Shared by the
 * owner's history list and the chat's saved-subtitles sheet. Lines load once, when the row mounts.
 */
export function MeetingPreview({
  code,
  meeting,
  api,
}: {
  code: string;
  meeting: HistorySessionSummary;
  api: MeetingPreviewApi;
}) {
  const [lines, setLines] = useState<string[] | null>(null);

  useEffect(() => {
    let live = true;
    api
      .get(code, meeting.session)
      .then((list) => live && setLines(previewLines(list)))
      .catch(() => live && setLines([]));
    return () => {
      live = false;
    };
  }, [api, code, meeting.session]);

  return (
    <span className="flex min-w-0 flex-col gap-1">
      <span className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-sm font-semibold">{meetingLabel(meeting.start)}</span>
        <span className="text-xs text-muted">{summaryText(meeting)}</span>
      </span>
      {meeting.answers > 0 && (
        <span className="pill-glass !w-fit !gap-0 !px-2 !py-0 text-[0.65rem]">Has answers</span>
      )}
      {lines === null && <span className="text-xs text-muted">Loading preview…</span>}
      {lines?.map((line, i) => (
        <span key={i} className="truncate text-xs text-muted">
          {line}
        </span>
      ))}
    </span>
  );
}
