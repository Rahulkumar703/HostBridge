import { useEffect, useMemo, useRef, useState } from 'react';
import { SUBTITLE_LINES_MAX } from '@hostbridge/shared';
import { buildCard, formatOffset, type CardSourceLine } from '../subtitles/subtitleCard';
import type { SubtitleSender } from '../messaging/subtitleSender';
import { Dialog } from './ui/Dialog';
import { SendIcon } from './Icons';

/** Only the latest lines are offered for choosing (a long meeting has thousands). */
const OFFER_MAX = 200;

/**
 * Choose which transcript lines go into the chat and send them. All offered lines start selected;
 * when more than the shared limits allow, the latest ones are sent and the dialog says so.
 */
export function SendSubtitlesDialog({
  code,
  lines,
  sender,
  onClose,
}: {
  /** The room the lines were made in. */
  code: string;
  lines: readonly CardSourceLine[];
  sender: SubtitleSender;
  onClose(): void;
}) {
  const offered = useMemo(() => lines.slice(-OFFER_MAX), [lines]);
  const [off, setOff] = useState<ReadonlySet<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const chosen = useMemo(() => offered.filter((_, i) => !off.has(i)), [offered, off]);
  const built = useMemo(() => buildCard(chosen), [chosen]);
  const live = sender.isLive(code);
  const first = offered[0]?.at ?? 0;

  const toggle = (index: number) =>
    setOff((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const send = async () => {
    if (!built || busy) return;
    setBusy(true);
    setResult(null);
    const outcome = await sender.send(code, built.card);
    if (!alive.current) return;
    setBusy(false);
    setResult(
      outcome.ok
        ? {
            ok: true,
            message: outcome.live
              ? 'Sent to the chat. Everyone in the call saw it.'
              : 'Sent to the chat.',
          }
        : { ok: false, message: outcome.message },
    );
  };

  return (
    <Dialog
      title="Send subtitles to the chat"
      onClose={onClose}
      size="md"
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            {result?.ok ? 'Close' : 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => void send()}
            disabled={!built || busy || result?.ok === true}
            className="btn btn-primary"
          >
            <SendIcon />
            {busy ? 'Sending…' : 'Send to chat'}
          </button>
        </>
      }
    >
      <div className="grid gap-2">
        <p className="text-sm text-muted">
          {live
            ? 'Everyone in the call sees these at once, and they are saved in the room chat for people who are signed in.'
            : 'They are saved in the room chat. People in the call now only see them if they are connected.'}
        </p>
        {lines.length > offered.length && (
          <p className="text-xs text-muted">
            Showing the latest {offered.length} of {lines.length} lines.
          </p>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setOff(new Set())}
            className="btn-secondary-glass btn-sm"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={() => setOff(new Set(offered.map((_, i) => i)))}
            className="btn-secondary-glass btn-sm"
          >
            Select none
          </button>
        </div>
        <ul aria-label="Lines to send" className="sub-scroll max-h-64 overflow-y-auto">
          {offered.map((line, i) => (
            <li key={`${line.at}-${i}`} className="py-0.5">
              <label className="flex cursor-pointer items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!off.has(i)}
                  onChange={() => toggle(i)}
                  className="mt-1 shrink-0"
                />
                <span className="min-w-0 break-words">
                  <span className="mr-1 text-xs text-muted">{formatOffset(line.at - first)}</span>
                  <span className="font-semibold">{line.speaker}</span>: {line.text}
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p role="status" className="text-xs text-muted">
          {built
            ? built.trimmed
              ? `Too many to send at once: the latest ${built.card.lines.length} of ${built.available} lines will be sent (at most ${SUBTITLE_LINES_MAX} lines, and a size limit).`
              : `${built.card.lines.length} ${built.card.lines.length === 1 ? 'line' : 'lines'} will be sent.`
            : 'Choose at least one line.'}
        </p>
        {result && (
          <p
            role={result.ok ? 'status' : 'alert'}
            className={result.ok ? 'text-sm' : 'alert-glass alert-glass-warn p-3 text-sm'}
          >
            {result.message}
          </p>
        )}
      </div>
    </Dialog>
  );
}
