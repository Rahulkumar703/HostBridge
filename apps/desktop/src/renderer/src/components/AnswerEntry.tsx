import { useEffect, useRef, useState } from 'react';
import { describeFailure, type AnswerProviderId, type FailureText } from '@hostbridge/shared';
import type { AnswerCard } from '../hooks/useAnswers';
import { CheckIcon, SparkIcon } from './Icons';
import { ProblemRow } from './ProblemRow';

const PROVIDER_NAMES: Record<AnswerProviderId, string> = { gemini: 'Gemini', groq: 'Groq' };

const SMALL_BUTTON =
  'btn-secondary-glass !px-2 !py-0.5 !text-xs !font-medium text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40';

/** The words for a failed card: from its kind, never the raw message; silent when cancelled. */
function answerFailureText(answer: AnswerCard): FailureText | null {
  if (answer.kind) {
    return describeFailure({
      kind: answer.kind,
      provider: answer.failedProvider ?? answer.provider,
      ...(answer.retryMinutes !== undefined ? { retryMinutes: answer.retryMinutes } : {}),
    });
  }
  return describeFailure({ kind: 'unknown' });
}

/** "Gemini · 3.5 Flash-Lite · key label": text only, never the key. */
function sourceLine(answer: AnswerCard): string {
  return [PROVIDER_NAMES[answer.provider], answer.model, answer.keyLabel]
    .filter((part) => part.trim() !== '')
    .join(' · ');
}

/**
 * One AI answer inside the subtitle list: full width, left aligned, on gold glass. It has no
 * live region of its own (streaming text is not read out; the panel header says "Answer ready");
 * only a failure uses role="alert".
 */
export function AnswerEntry({
  answer,
  onCancel,
  onDismiss,
  onCopy,
  onOpenSettings,
}: {
  answer: AnswerCard;
  onCancel(id: string): void;
  onDismiss(id: string): void;
  /** Copies the text; resolves true when it worked. */
  onCopy(text: string): Promise<boolean>;
  /** Shown as a button on problems the settings can fix (a missing or rejected key). */
  onOpenSettings?(tab: 'apis' | 'subtitles'): void;
}) {
  const failure = answer.state === 'failed' ? answerFailureText(answer) : null;
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const answering = answer.state === 'answering';

  const copy = () => {
    void onCopy(answer.text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <article
      aria-label="Answer"
      aria-busy={answering}
      className="answer-glass flex w-full flex-col gap-1 px-3 py-2 text-left"
    >
      <div className="flex items-center justify-between gap-2">
        <p className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-accent">
          <span aria-hidden className="[&_svg]:size-4">
            <SparkIcon />
          </span>
          Answer
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {answering ? (
            <button type="button" onClick={() => onCancel(answer.id)} className={SMALL_BUTTON}>
              Cancel
            </button>
          ) : (
            <>
              {answer.state === 'done' && (
                <button
                  type="button"
                  onClick={copy}
                  disabled={answer.text === ''}
                  aria-label="Copy answer"
                  className={`${SMALL_BUTTON} inline-flex items-center gap-1 [&_svg]:h-3 [&_svg]:w-3`}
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
              <button
                type="button"
                onClick={() => onDismiss(answer.id)}
                aria-label="Dismiss answer"
                className={SMALL_BUTTON}
              >
                Dismiss
              </button>
            </>
          )}
        </div>
      </div>
      {answer.question !== '' && (
        <p className="truncate text-xs text-muted" title={answer.question}>
          {answer.question}
        </p>
      )}
      {answer.text === '' ? (
        answering && <div aria-hidden className="skeleton-glass h-2 w-full" />
      ) : (
        <p className="text-lg leading-snug break-words whitespace-pre-wrap text-fg">
          {answer.text}
        </p>
      )}
      {answer.state === 'failed' && failure !== null && (
        <ProblemRow
          message={failure.message}
          {...(failure.action === 'settings' && onOpenSettings
            ? { actionLabel: 'Open API settings', onAction: () => onOpenSettings('apis') }
            : {})}
        />
      )}
      <p className="truncate text-xs text-muted">{sourceLine(answer)}</p>
    </article>
  );
}
