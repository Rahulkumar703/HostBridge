/**
 * The worker's copy of final subtitle lines for pasting into the browser (ADR-0033), and of who starts
 * and stops speaking (never what is said), so main can tell a pause from the end.
 * Main switches it on only while pasting is on; while off nothing is copied or posted.
 */
export interface EngineLine {
  sourceId: string;
  seq: number;
  text: string;
  final: boolean;
}

export interface LineTap {
  setEnabled(enabled: boolean): void;
  /** Called for every line the engine emits; posts a copy of final, non-empty lines when enabled. */
  offer(line: EngineLine): void;
  /** Called when a source starts or stops speaking. */
  listening(event: { sourceId: string; speaking: boolean }): void;
}

export function createLineTap(
  post: (
    message:
      | { type: 'line'; sourceId: string; seq: number; text: string }
      | { type: 'speaking'; sourceId: string; speaking: boolean },
  ) => void,
): LineTap {
  let enabled = false;
  return {
    setEnabled(next) {
      enabled = next;
    },
    offer(line) {
      if (!enabled || !line.final || line.text.trim() === '') return;
      post({ type: 'line', sourceId: line.sourceId, seq: line.seq, text: line.text });
    },
    listening({ sourceId, speaking }) {
      if (enabled) post({ type: 'speaking', sourceId, speaking });
    },
  };
}
