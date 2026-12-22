import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { HistoryEntry, HistorySessionSummary } from '@hostbridge/shared';
import type { DmStoreApi } from '../messaging/dmStore';
import { Dialog } from './ui/Dialog';
import { Toggle } from './ui/Toggle';
import {
  ChatTargetPicker,
  sendSummary,
  targetConversation,
  wait,
  type Target,
} from './ChatTargetPicker';
import { buildChatMessages } from './chatHistoryText';
import { useSubtitleSender } from '../messaging/SubtitleSenderContext';
import { buildCard, linesFromHistory } from '../subtitles/subtitleCard';
import { MeetingPreview, meetingLabel, type MeetingPreviewApi } from './MeetingPreview';
import { SendIcon } from './Icons';

/** My rooms provides the chat store so the saved-history lists can offer "Share". */
const ShareStoreContext = createContext<DmStoreApi | null>(null);
export const ShareStoreProvider = ShareStoreContext.Provider;
export const useShareStore = () => useContext(ShareStoreContext);

/** One saved meeting that can be shared. */
export type ShareApi = MeetingPreviewApi;

/** The Share button for one saved meeting; hidden when no chat store is provided. */
export function ShareButton({ onClick }: { onClick(): void }) {
  if (!useShareStore()) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label="Share saved subtitles"
      className="btn-secondary-glass btn-sm shrink-0"
    >
      <SendIcon />
      Share
    </button>
  );
}

/**
 * Share one saved meeting to any chats (ADR-0026, ADR-0015): pick existing chats or people found
 * by search, optionally leave the answers out, and send the same short messages as "send to chat".
 */
export function ShareSubtitlesDialog({
  code,
  meeting,
  api,
  store,
  onClose,
  pauseMs = 300,
}: {
  code: string;
  meeting: HistorySessionSummary;
  api: ShareApi;
  store: DmStoreApi;
  onClose(): void;
  /** Pause between messages to one chat (tests use 0). */
  pauseMs?: number;
}) {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [includeAnswers, setIncludeAnswers] = useState(true);
  const [picked, setPicked] = useState<Map<string, Target>>(new Map());
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    api
      .get(code, meeting.session)
      .then((list) => live.current && setEntries(list))
      .catch(() => live.current && setLoadFailed(true));
    return () => {
      live.current = false;
    };
  }, [api, code, meeting.session]);

  const sender = useSubtitleSender();
  const card = useMemo(
    () => buildCard(linesFromHistory(entries ?? [], includeAnswers))?.card ?? null,
    [entries, includeAnswers],
  );
  const text = useMemo(
    () => buildChatMessages(entries ?? [], { includeAnswers }),
    [entries, includeAnswers],
  );

  const count = picked.size;
  const hasAnswers = meeting.answers > 0;
  const nothing = entries !== null && text.messages.length === 0;

  async function send() {
    const targets = [...picked.values()];
    setRunning(true);
    const sent: string[] = [];
    const failed: Target[] = [];
    for (const [i, target] of targets.entries()) {
      if (!live.current) return;
      setStatus(`Sending to ${target.name} (${i + 1} of ${targets.length})…`);
      let ok = true;
      try {
        const conversation = await targetConversation(store, target);
        if (card && conversation.kind === 'room' && sender) {
          ok = (await sender.send(conversation.code, card)).ok;
        } else if (card) {
          ok = await store.sendCard(conversation, card);
        } else {
          for (const [m, message] of text.messages.entries()) {
            if (m > 0) await wait(pauseMs);
            if (!(await store.sendText(conversation, message))) {
              ok = false;
              break;
            }
          }
        }
      } catch {
        ok = false;
      }
      if (ok) sent.push(target.name);
      else failed.push(target);
    }
    if (!live.current) return;
    setRunning(false);
    setPicked(new Map(failed.map((t) => [t.key, t])));
    setStatus(sendSummary(sent, failed));
  }

  const failedNote = status.includes('Could not send');

  return (
    <Dialog
      title="Share subtitles"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn-secondary-glass btn-sm">
            Close
          </button>
          <button
            type="button"
            disabled={count === 0 || running || nothing || entries === null}
            onClick={() => void send()}
            className="btn btn-primary btn-sm"
          >
            <SendIcon />
            {`Send to ${count} ${count === 1 ? 'chat' : 'chats'}`}
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <div className="row-glass rounded-field px-3 py-2">
          <MeetingPreview code={code} meeting={meeting} api={api} />
        </div>
        {loadFailed && (
          <p role="alert" className="alert-glass alert-glass-warn p-3 text-sm">
            Could not load {meetingLabel(meeting.start)}. Close this and try again.
          </p>
        )}
        {hasAnswers && (
          <Toggle
            label="Include answers"
            description="Turn off to share only what was said."
            checked={includeAnswers}
            onChange={setIncludeAnswers}
            disabled={running}
          />
        )}
        {entries !== null && (
          <p className="text-xs text-muted">
            {nothing
              ? 'Nothing to share.'
              : `${text.sent} ${text.sent === 1 ? 'item' : 'items'} in ${text.messages.length} ${text.messages.length === 1 ? 'message' : 'messages'}${text.sent < text.total ? ` (the first ${text.sent} of ${text.total} fit)` : ''}`}
          </p>
        )}

        <ChatTargetPicker store={store} picked={picked} onChange={setPicked} disabled={running} />

        <p role="status" className={`text-sm ${failedNote ? 'text-danger' : 'text-muted'}`}>
          {status}
        </p>
      </div>
    </Dialog>
  );
}
