import { useEffect, useRef, useState } from 'react';
import type {
  HistoryApi,
  HistoryEntry,
  HistorySessionSummary,
  SubtitleCard,
} from '@hostbridge/shared';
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

type Meeting = HistorySessionSummary & { code: string };

function Empty() {
  return (
    <div className="flex flex-col items-center gap-2 px-2 py-3 text-center text-muted">
      <EmptySubtitlesArt />
      <p className="text-sm">
        Nothing saved yet. Captions of rooms you own and direct calls show here when &quot;Save
        captions on this PC&quot; is on in Settings &gt; Captions.
      </p>
    </div>
  );
}

/**
 * The "Subtitles" tab of the composer popup. Saved meetings show as tiles; picking
 * one shows what will be sent, and "Send subtitles" posts the subtitle lines (only what was said)
 * within the chat limits. Without a room code or history API it only explains where subtitles are
 * saved.
 */
export function SavedSubtitlesPicker({
  codes,
  api,
  send,
  sendCard,
}: {
  /** The rooms whose saved captions can go to this chat. */
  codes: readonly string[];
  api: SavedSubtitlesApi | undefined;
  send(text: string): Promise<void>;
  /** Sends to a chat that is not the room itself (a person); without it the room gets the card. */
  sendCard?(card: SubtitleCard): Promise<boolean>;
}) {
  const [meetings, setMeetings] = useState<Meeting[] | null>(null);
  const [picked, setPicked] = useState<Meeting | null>(null);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const alive = useRef(true);
  const sender = useSubtitleSender();

  const wanted = codes.join(',');
  useEffect(() => {
    alive.current = true;
    if (wanted && api) {
      Promise.all(
        wanted
          .split(',')
          .map(async (code) => (await api.sessions(code)).map((m) => ({ ...m, code }))),
      )
        .then((all) => alive.current && setMeetings(all.flat().sort((a, b) => b.start - a.start)))
        .catch(() => alive.current && setProblem('Could not load the saved captions. Try again.'));
    }
    return () => {
      alive.current = false;
    };
  }, [api, wanted]);

  if (!wanted || !api) return <Empty />;

  const choose = (meeting: Meeting) => {
    setPicked(meeting);
    setEntries(null);
    setProblem('');
    setDone(false);
    api
      .get(meeting.code, meeting.session)
      .then((list) => alive.current && setEntries(list))
      .catch(() => alive.current && setProblem('Could not load this meeting. Try again.'));
  };

  const built = entries ? buildChatMessages(entries) : null;
  const card = entries ? (buildCard(linesFromHistory(entries))?.card ?? null) : null;
  const canSend = !!built && built.messages.length > 0 && !busy && !done;

  const sendAll = async () => {
    if (!built || built.messages.length === 0 || busy) return;
    setBusy(true);
    try {
      if (sendCard && card) {
        if (!(await sendCard(card))) throw new Error('Not sent');
      } else if (sender && card && picked) {
        const result = await sender.send(picked.code, card);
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
      {meetings?.length === 0 && <Empty />}
      {meetings && meetings.length > 0 && (
        <>
          <p className="text-xs text-muted">
            Choose a meeting. Everyone in the chat sees it as a caption card.
          </p>
          <ul
            aria-label="Saved meetings"
            className="sub-scroll grid max-h-[min(11rem,30vh)] grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-1.5 overflow-x-hidden overflow-y-auto"
          >
            {meetings.map((m) => (
              <li key={`${m.code} ${m.session}`} className="min-w-0">
                <button
                  type="button"
                  aria-pressed={picked === m}
                  onClick={() => choose(m)}
                  className={`block h-full w-full rounded-field px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent ${picked === m ? 'gold-glass text-accent-ink [&_.text-muted]:text-accent-ink/80' : 'row-glass hover:bg-white/10'}`}
                >
                  <MeetingPreview code={m.code} meeting={m} api={api} />
                </button>
              </li>
            ))}
          </ul>
        </>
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
          {busy ? 'Sending…' : 'Send captions'}
        </button>
      )}
    </>
  );
}
