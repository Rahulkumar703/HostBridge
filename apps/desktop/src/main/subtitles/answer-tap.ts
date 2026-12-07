/**
 * The worker's copy of final subtitle lines for realtime answers (RA-03, ADR-0019).
 * Main switches it on only while answering is enabled; while off nothing is copied or posted.
 */
export interface FinalLine {
  sourceId: string;
  seq: number;
  text: string;
  final: boolean;
}

export interface AnswerTap {
  setEnabled(enabled: boolean): void;
  /** Called for every line the engine emits; posts a copy of final, non-empty lines when enabled. */
  offer(line: FinalLine): void;
}

export function createAnswerTap(
  post: (message: { type: 'line'; sourceId: string; seq: number; text: string }) => void,
): AnswerTap {
  let enabled = false;
  return {
    setEnabled(next) {
      enabled = next;
    },
    offer(line) {
      if (!enabled || !line.final || line.text.trim() === '') return;
      post({ type: 'line', sourceId: line.sourceId, seq: line.seq, text: line.text });
    },
  };
}
