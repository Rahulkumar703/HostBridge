import { useEffect, useRef, useState } from 'react';
import { useSubtitleSender } from '../messaging/SubtitleSenderContext';
import { linesFromLive, type CardSourceLine } from '../subtitles/subtitleCard';
import type { SubtitleLine } from '../subtitles/types';
import { SendIcon } from './Icons';
import { SendSubtitlesDialog } from './SendSubtitlesDialog';

/**
 * "Send to chat" (icon and label) with its dialog. Shown only to signed-in people (the sender comes
 * from context) and only when the room code of the lines is known. `getLines` is read when the
 * button is pressed, so the owner of the lines does not re-render on every change.
 */
export function SendToChat({
  code,
  hasLines,
  getLines,
  className = 'btn-secondary-glass btn-sm',
}: {
  code: string | null | undefined;
  hasLines: boolean;
  getLines(): Promise<CardSourceLine[]> | CardSourceLine[];
  className?: string;
}) {
  const sender = useSubtitleSender();
  const [lines, setLines] = useState<CardSourceLine[] | null>(null);
  const [problem, setProblem] = useState('');
  if (!sender || !code) return null;

  const open = async () => {
    setProblem('');
    try {
      const picked = await getLines();
      if (picked.length === 0) setProblem('There are no subtitle lines to send yet.');
      else setLines(picked);
    } catch {
      setProblem('Could not load the lines. Try again.');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        disabled={!hasLines}
        aria-label="Send subtitles to the chat"
        title="Send subtitles to the chat"
        className={`${className} disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-3.5`}
      >
        <SendIcon />
        Send to chat
      </button>
      {problem && (
        <span role="alert" className="text-xs text-warn">
          {problem}
        </span>
      )}
      {lines && (
        <SendSubtitlesDialog
          code={code}
          lines={lines}
          sender={sender}
          onClose={() => setLines(null)}
        />
      )}
    </>
  );
}

/**
 * The live subtitle window's button. It notes when each finished line was first seen (the engine
 * gives no clock), so the sent card keeps the real gaps between lines.
 */
export function LiveSendToChat({
  code,
  lines,
  nameOf,
}: {
  code: string | null | undefined;
  lines: readonly SubtitleLine[];
  nameOf(sourceId: string): string;
}) {
  const times = useRef(new Map<number, number>());
  useEffect(() => {
    const now = Date.now();
    for (const line of lines) {
      if (line.final && !times.current.has(line.id)) times.current.set(line.id, now);
    }
  }, [lines]);
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const nameRef = useRef(nameOf);
  nameRef.current = nameOf;
  return (
    <SendToChat
      code={code}
      hasLines={lines.some((l) => l.final)}
      getLines={() => linesFromLive(linesRef.current, nameRef.current, times.current, Date.now())}
    />
  );
}
