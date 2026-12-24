import {
  SUBTITLE_LINES_MAX,
  SUBTITLE_LINE_TEXT_MAX,
  SUBTITLE_SPEAKER_MAX,
  SUBTITLE_TITLE_MAX,
  SUBTITLE_TOTAL_CHARS_MAX,
  cleanChatText,
  cleanMultilineText,
  subtitleCardSchema,
  COPY_SUBTITLE_TEXT_MAX,
  type HistoryEntry,
  type SubtitleCard,
} from '@hostbridge/shared';

/** One transcript line before it is put into a card. `at` is epoch milliseconds. */
export interface CardSourceLine {
  speaker: string;
  source: 'microphone' | 'screen' | null;
  text: string;
  at: number;
}

export interface BuiltCard {
  card: SubtitleCard;
  /** Lines that were available (after splitting very long ones). */
  available: number;
  /** True when older lines were left out to fit the shared limits. */
  trimmed: boolean;
}

/** Splits a long text at spaces so every piece fits one card line. */
function pieces(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > SUBTITLE_LINE_TEXT_MAX) {
    const cut = Math.max(
      rest.lastIndexOf(' ', SUBTITLE_LINE_TEXT_MAX),
      rest.lastIndexOf('\n', SUBTITLE_LINE_TEXT_MAX),
    );
    const at = cut > SUBTITLE_LINE_TEXT_MAX / 2 ? cut : SUBTITLE_LINE_TEXT_MAX;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out.filter((p) => p !== '');
}

/**
 * Builds the card to send: the latest lines that fit the shared limits (at most
 * SUBTITLE_LINES_MAX lines and SUBTITLE_TOTAL_CHARS_MAX characters). Null when nothing is left.
 */
export function buildCard(lines: readonly CardSourceLine[], title?: string): BuiltCard | null {
  const flat: CardSourceLine[] = [];
  for (const line of lines) {
    const speaker = cleanChatText(line.speaker).slice(0, SUBTITLE_SPEAKER_MAX) || 'Guest';
    for (const text of pieces(cleanMultilineText(line.text))) flat.push({ ...line, speaker, text });
  }
  const chosen: CardSourceLine[] = [];
  let chars = 0;
  for (let i = flat.length - 1; i >= 0; i--) {
    const line = flat[i];
    if (!line) continue;
    const size = line.speaker.length + line.text.length;
    if (chosen.length >= SUBTITLE_LINES_MAX || chars + size > SUBTITLE_TOTAL_CHARS_MAX) break;
    chosen.unshift(line);
    chars += size;
  }
  const first = chosen[0];
  if (!first) return null;
  const cleanTitle = title ? cleanChatText(title).slice(0, SUBTITLE_TITLE_MAX) : '';
  const parsed = subtitleCardSchema.safeParse({
    lines: chosen.map((l) => ({
      speaker: l.speaker,
      source: l.source,
      text: l.text,
      atMs: Math.min(86_400_000, Math.max(0, Math.round(l.at - first.at))),
    })),
    startedAt: new Date(first.at).toISOString(),
    ...(cleanTitle ? { title: cleanTitle } : {}),
  });
  if (!parsed.success) return null;
  return { card: parsed.data, available: flat.length, trimmed: chosen.length < flat.length };
}

/** Speaker of a card line that carries the question of the answer after it (no source). */
export const QUESTION_SPEAKER = 'Question';
/** Speaker of a card line that carries an answer (no source). */
export const ANSWER_SPEAKER = 'Answer';

/** Answers travel as lines spoken by "Answer" with no source (a card has no other kind). */
export const isAnswerLine = (line: { speaker: string; source: string | null }) =>
  line.speaker === ANSWER_SPEAKER && line.source === null;

/** The question of the next answer, when it was not saved as a spoken line. */
export const isQuestionLine = (line: { speaker: string; source: string | null }) =>
  line.speaker === QUESTION_SPEAKER && line.source === null;

const squash = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * The answers whose question (`q`) is not among the spoken lines since the previous answer, so it
 * must be shown with the answer (your own voice when it was not saved, or an older file). Saved
 * history and subtitle cards both use this, so a question shows once in either.
 */
export function answersWithUnspokenQuestion(entries: readonly HistoryEntry[]): Set<HistoryEntry> {
  const out = new Set<HistoryEntry>();
  let spoken: string[] = [];
  for (const e of entries) {
    if (e.kind === 'line') {
      spoken.push(e.text);
      continue;
    }
    const question = e.q?.trim() ?? '';
    if (question && !squash(spoken.join(' ')).includes(squash(question))) out.add(e);
    spoken = [];
  }
  return out;
}

/**
 * Saved history as card lines. Answers become "Answer" lines (question order kept) when asked. An
 * answer's question that is not among the saved lines is what you said, so it is a "Question" line
 * before the answer, and stays when answers are left out.
 */
export function linesFromHistory(
  entries: readonly HistoryEntry[],
  includeAnswers: boolean,
): CardSourceLine[] {
  const unspoken = answersWithUnspokenQuestion(entries);
  const out: CardSourceLine[] = [];
  for (const e of entries) {
    if (e.kind === 'line') {
      out.push({
        speaker: e.who,
        source: e.src === 'share' ? 'screen' : 'microphone',
        text: e.text,
        at: e.t,
      });
      continue;
    }
    if (unspoken.has(e)) {
      out.push({
        speaker: QUESTION_SPEAKER,
        source: null,
        text: e.q?.trim() ?? '',
        at: Math.min(e.qt ?? e.t, e.t),
      });
    }
    if (includeAnswers) out.push({ speaker: ANSWER_SPEAKER, source: null, text: e.text, at: e.t });
  }
  return out;
}

/** A stable colour class (0 to 3 for voices, 4 to 7 for shared screens) from the speaker's name. */
export function toneOf(who: string, share: boolean): string {
  let h = 0;
  for (let i = 0; i < who.length; i++) h = (h * 31 + who.charCodeAt(i)) % 4;
  return `sub-c${share ? h + 4 : h}`;
}

/** '0:32', '12:05', '1:03:09': time since the first line. */
export function formatOffset(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/**
 * Plain text for the clipboard. The clipboard bridge accepts COPY_SUBTITLE_TEXT_MAX characters, so
 * the latest lines that fit are copied; `count` tells how many that is.
 */
export function cardCopyText(card: SubtitleCard): { text: string; count: number } {
  const rows = card.lines.map((l) => `${l.speaker}: ${l.text}`);
  const picked: string[] = [];
  let size = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i] ?? '';
    const next = size + row.length + (picked.length > 0 ? 1 : 0);
    if (next > COPY_SUBTITLE_TEXT_MAX) break;
    picked.unshift(row);
    size = next;
  }
  return { text: picked.join('\n'), count: picked.length };
}
