import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnswerQuestion } from './AnswerQuestion';
import { CheckIcon } from './Icons';
import { Markdown } from './Markdown';

/** A finished answer, as saved by an older version of the app (history or a subtitle card). */
export interface SavedAnswer {
  /** The question, when the answer has to show it (it is not on screen as a line). */
  question?: string | null;
  text: string;
  model?: string | undefined;
}

/**
 * One saved answer: a single Markdown block on gold glass, with its question. Used by saved
 * history and by subtitle cards in chat, so both look the same.
 */
export function AnswerEntry({
  answer,
  time,
  onCopy,
}: {
  answer: SavedAnswer;
  /** When it was given, shown beside the label. */
  time?: ReactNode;
  /** Copies the text; resolves true when it worked. Without it there is no Copy button. */
  onCopy?(text: string): Promise<boolean>;
}) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = () => {
    void onCopy?.(answer.text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <article
      aria-label="Answer"
      className="answer-glass flex w-full flex-col gap-1 px-3 py-2 text-left"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-accent">
          Answer
          {time !== undefined && <span className="font-normal text-muted">{time}</span>}
        </p>
        {onCopy && (
          <button
            type="button"
            onClick={copy}
            aria-label="Copy answer"
            className="btn-secondary-glass inline-flex shrink-0 items-center gap-1 !px-2 !py-0.5 !text-xs !font-medium text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent [&_svg]:h-3 [&_svg]:w-3"
          >
            {copied ? (
              <>
                <CheckIcon />
                Copied
              </>
            ) : (
              'Copy'
            )}
          </button>
        )}
      </div>
      {answer.question && <AnswerQuestion text={answer.question} />}
      <Markdown text={answer.text} />
      {answer.model && <p className="truncate text-xs text-muted">{answer.model}</p>}
    </article>
  );
}
