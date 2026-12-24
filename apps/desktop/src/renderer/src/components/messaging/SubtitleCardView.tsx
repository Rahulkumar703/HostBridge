import { memo, useEffect, useId, useRef, useState } from 'react';
import type { SubtitleCard } from '@hostbridge/shared';
import {
  cardCopyText,
  formatOffset,
  isAnswerLine,
  isQuestionLine,
} from '../../subtitles/subtitleCard';
import { CaptionsIcon, CheckIcon, CopyIcon } from '../Icons';
import { SubtitleRow } from '../SubtitleRow';
import { AnswerQuestion } from '../AnswerQuestion';
import { Markdown } from '../Markdown';

/** From this many lines on, the card collapses and offers "Show all". */
const COLLAPSE_FROM = 4;

/**
 * A subtitle card in a chat bubble: header "Subtitles, N lines, time", the lines like the subtitle
 * window shows them (never cut), "Show all" to enlarge, and a Copy button. The text can be selected.
 * The sender's name is shown by the surrounding list (avatar hover or the name above the bubble).
 */
function SubtitleCardViewImpl({
  card,
  time,
  mine = false,
}: {
  card: SubtitleCard;
  /** The clock text of the message, for example "10:42 AM". */
  time: string;
  mine?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const [note, setNote] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const listId = useId();
  useEffect(() => () => clearTimeout(timer.current), []);
  const count = card.lines.length;
  const collapsible = count >= COLLAPSE_FROM;

  const copy = () => {
    const { text, count: copied } = cardCopyText(card);
    window.hostbridge.copySubtitleText(text).then(
      () => say(copied < count ? `Copied the last ${copied} lines` : 'Copied'),
      () => say('Could not copy'),
    );
  };
  const say = (message: string) => {
    setNote(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setNote(''), 2500);
  };

  return (
    <article
      aria-label={`Subtitles, ${count} ${count === 1 ? 'line' : 'lines'}`}
      className={`w-full min-w-0 rounded-card px-3 py-2 ${mine ? 'row-glass border border-accent/40' : 'row-glass'}`}
    >
      <header className="flex items-center gap-1.5 text-xs font-semibold">
        <span aria-hidden className="[&_svg]:size-4">
          <CaptionsIcon />
        </span>
        <span className="min-w-0 flex-1 truncate">
          {card.title ? `${card.title} · ` : ''}Subtitles · {count} {count === 1 ? 'line' : 'lines'}{' '}
          · {time}
        </span>
        <button
          type="button"
          onClick={copy}
          aria-label="Copy subtitles"
          className="btn-secondary-glass btn-sm focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-3.5"
        >
          {note === 'Copied' ? <CheckIcon /> : <CopyIcon />}
          Copy
        </button>
      </header>
      <ul
        id={listId}
        aria-label="Subtitle lines"
        tabIndex={0}
        className={`sub-scroll mt-1 overflow-x-hidden overflow-y-auto ${
          expanded ? 'max-h-[28rem]' : collapsible ? 'max-h-36' : ''
        }`}
      >
        {card.lines.map((line, i) => {
          const prev = card.lines[i - 1];
          const next = card.lines[i + 1];
          // A question line is drawn inside the answer after it, like the saved-history popup.
          if (isQuestionLine(line) && next && isAnswerLine(next)) return null;
          if (isAnswerLine(line)) {
            const question = prev && isQuestionLine(prev) ? prev.text : null;
            return (
              <li key={i} className="my-2 first:mt-0">
                <div className="answer-glass flex flex-col gap-1 px-3 py-2">
                  <p className="text-xs font-semibold text-accent">
                    Answer
                    <span className="ml-1.5 font-normal text-muted">{formatOffset(line.atMs)}</span>
                  </p>
                  {question && <AnswerQuestion text={question} />}
                  <Markdown text={line.text} />
                </div>
              </li>
            );
          }
          return (
            <SubtitleRow
              key={i}
              speaker={line.speaker}
              source={line.source}
              text={line.text}
              time={formatOffset(line.atMs)}
              same={
                prev !== undefined && prev.speaker === line.speaker && prev.source === line.source
              }
            />
          );
        })}
      </ul>
      <div className="mt-1 flex items-center gap-2">
        {collapsible && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={listId}
            className="btn-secondary-glass btn-sm focus-visible:outline-2 focus-visible:outline-accent"
          >
            {expanded ? 'Show less' : 'Show all'}
          </button>
        )}
        <span role="status" className="text-xs text-muted">
          {note}
        </span>
      </div>
    </article>
  );
}

export const SubtitleCardView = memo(SubtitleCardViewImpl);
