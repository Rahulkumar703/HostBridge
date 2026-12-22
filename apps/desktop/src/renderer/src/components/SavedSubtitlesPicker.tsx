import { useEffect, useRef, useState } from 'react';
import type { HistoryApi, HistoryEntry, HistorySessionSummary } from '@hostbridge/shared';
import {
  buildChatMessages,
  HISTORY_CHAT_MAX_MESSAGES,
  sendMeetingMessages,
} from './chatHistoryText';
import { useSubtitleSender } from '../messaging/SubtitleSenderContext';
import { buildCard, linesFromHistory } from '../subtitles/subtitleCard';
import { EmptySubtitlesArt } from './ComposerIcons';
import { SendIcon } from './Icons';
import { MeetingPreview } from './MeetingPreview';

export type SavedSubtitlesApi = Pick<HistoryApi, 'sessions' | 'get'>;

function Empty({ children }: { children: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-2 py-3 text-center text-muted">
      <EmptySubtitlesArt />
      <p className="text-sm">{children}</p>
    </div>
  );
}

/**
 * The "Subtitles" tab of the composer popup. Saved meetings of this room show as tiles; picking
 * one shows what will be sent, and "Send subtitles" posts it as text ("Q: ... A: ..." when it has
 * answers, else the subtitle lines) within the chat limits. Without a room code or history API
 * it only explains where subtitles are saved.
 */
export function SavedSubtitlesPicker({
  code,
  api,
  send,
}: {
  code?: string;
  api?: SavedSubtitlesApi;
  send(text: string): Promise<void>;
}) {
  const [meetings, setMeetings] = useState<HistorySessionSummary[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const alive = useRef(true);
  const sender = useSubtitleSender();

  useEffect(() => {
    alive.current = true;
    if (code && api) {
      api
        .sessions(code)
        .then((list) => alive.current && setMeetings(list))
        .catch(() => alive.current && setProblem('Could not load the saved subtitles. Try again.'));
    }
    return () => {
      alive.current = false;
    };
  }, [api, code]);

  if (!code || !api) {
    return (
      <Empty>
        Nothing saved here. History is saved for rooms you own, or direct calls, when &quot;Save
        history&quot; is on in Settings &gt; Subtitles.
      </Empty>
    );
  }

  const choose = (session: string) => {
    setPicked(session);
    setEntries(null);
    setProblem('');
    setDone(false);
    api
      .get(code, session)
      .then((list) => alive.current && setEntries(list))
      .catch(() => alive.current && setProblem('Could not load this meeting. Try again.'));
  };

  const built = entries ? buildChatMessages(entries, { includeAnswers }) : null;
  const hasAnswers = !!meetings?.find((m) => m.session === picked)?.answers;
  const card = entries
    ? (buildCard(linesFromHistory(entries, includeAnswers))?.card ?? null)
    : null;
  const canSend = !!built && built.messages.length > 0 && !busy && !done;

  const sendAll = async () => {
    if (!built || built.messages.length === 0 || busy) return;
    setBusy(true);
    try {
      if (sender && card && code) {
        const result = await sender.send(code, card);
        if (!result.ok) throw new Error(result.message);
      } else {
        await sendMeetingMessages(built.messages, send);
      }
      if (alive.current) setDone(true);
    } catch {
      if (alive.current) setProblem('Could not send everything. Try again.');
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  return (
    <>
      {meetings === null && !problem && <p className="text-sm text-muted">Loading…</p>}
      {meetings?.length === 0 && (
        <Empty>
          Nothing saved yet. History is saved for rooms you own, or direct calls, when &quot;Save
          history&quot; is on in Settings &gt; Subtitles.
        </Empty>
      )}
      {meetings && meetings.length > 0 && (
        <>
          <p className="text-xs text-muted">
            Choose a meeting. Everyone in the chat sees it as a subtitle card.
          </p>
          <ul
            aria-label="Saved meetings"
            className="sub-scroll grid max-h-[min(11rem,30vh)] grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-1.5 overflow-x-hidden overflow-y-auto"
          >
            {meetings.map((m) => (
              <li key={m.session} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={picked === m.session}
                  onClick={() => choose(m.session)}
                  className={`block h-full w-full rounded-field px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent ${picked === m.session ? 'gold-glass text-accent-ink' : 'row-glass hover:bg-white/10'}`}
                >
                  <MeetingPreview code={code} meeting={m} api={api} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {picked && hasAnswers && (
        <label className="flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={includeAnswers}
            disabled={busy}
            onChange={(event) => {
              setIncludeAnswers(event.target.checked);
              setDone(false);
            }}
          />
          Include answers
        </label>
      )}
      {built && (
        <p role="status" className="text-xs text-muted">
          {built.messages.length === 0
            ? 'This meeting has nothing to send.'
            : built.sent < built.total
              ? `Too long for the chat: the first ${built.sent} of ${built.total} items will be sent (at most ${HISTORY_CHAT_MAX_MESSAGES} messages of 500 characters).`
              : `${built.total} ${built.total === 1 ? 'item' : 'items'} will be sent in ${built.messages.length} ${built.messages.length === 1 ? 'message' : 'messages'}.`}
        </p>
      )}
      {done && (
        <p role="status" className="text-sm">
          Sent to the chat.
        </p>
      )}
      {problem && (
        <p role="alert" className="alert-glass alert-glass-warn p-2 text-xs">
          {problem}
        </p>
      )}
      {meetings && meetings.length > 0 && (
        <button
          type="button"
          onClick={() => void sendAll()}
          disabled={!canSend}
          className="btn btn-primary w-full disabled:opacity-40"
        >
          <SendIcon />
          {busy ? 'Sending…' : 'Send subtitles'}
        </button>
      )}
    </>
  );
}
