/**
 * The question an answer replies to, inside the answer block (`answer-glass`). Saved history and
 * shared subtitle cards show it in full and readable, because your own voice is not saved as a
 * subtitle line, so this is the only place the question appears. The live answer card uses
 * `compact`: one muted line, since the spoken question is the subtitle row just above it.
 */
export function AnswerQuestion({ text, compact = false }: { text: string; compact?: boolean }) {
  if (compact) {
    return (
      <p className="truncate text-xs text-muted" title={text}>
        {text}
      </p>
    );
  }
  return (
    <p
      data-testid="answer-question"
      className="border-l-2 border-accent/60 pl-2 text-base leading-snug font-semibold break-words text-fg"
    >
      {text}
    </p>
  );
}
