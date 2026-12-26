/**
 * The question an answer replies to, inside the answer block (`answer-glass`). It is shown in full,
 * because your own voice is not saved as a subtitle line, so this is the only place it appears.
 */
export function AnswerQuestion({ text }: { text: string }) {
  return (
    <p
      data-testid="answer-question"
      className="border-l-2 border-accent/60 pl-2 text-base leading-snug font-semibold break-words text-fg"
    >
      {text}
    </p>
  );
}
