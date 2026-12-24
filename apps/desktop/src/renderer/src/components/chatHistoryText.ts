import { cleanChatText, CHAT_MAX_TEXT, type HistoryEntry } from '@hostbridge/shared';
import { linesFromHistory } from '../subtitles/subtitleCard';

/**
 * Chat messages are limited to 500 characters and others drop more than 5 messages in 5 seconds
 * from one sender (ADR-0015), so at most this many are sent for one saved meeting.
 */
export const HISTORY_CHAT_MAX_MESSAGES = 4;

export interface ChatHistoryText {
  messages: string[];
  /** Items (question and answer pairs, or lines) in the meeting. */
  total: number;
  /** Items that fit in the messages. */
  sent: number;
}

/** Text items: "Q: ... A: ..." for each answer when the meeting has answers, else "Who: line". */
function items(entries: readonly HistoryEntry[], includeAnswers: boolean): string[] {
  const answers = includeAnswers ? entries.filter((e) => e.kind === 'answer') : [];
  if (answers.length === 0) {
    // What was said, with the questions that were only saved inside answers (your own voice).
    return linesFromHistory(entries, false).map((l) => `${l.speaker}: ${l.text}`);
  }
  const byId = new Map<number, string>();
  for (const e of entries) if (e.kind === 'line') byId.set(e.t, e.text);
  return answers.map((a) => {
    const question = a.q ?? (a.qt !== undefined ? byId.get(a.qt) : undefined) ?? '';
    return question ? `Q: ${question} A: ${a.text}` : `A: ${a.text}`;
  });
}

/** Cuts a long text at spaces into pieces that each fit one message. */
function split(text: string): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > CHAT_MAX_TEXT) {
    const cut = rest.lastIndexOf(' ', CHAT_MAX_TEXT);
    const at = cut > CHAT_MAX_TEXT / 2 ? cut : CHAT_MAX_TEXT;
    out.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Packs a saved meeting into chat messages. Chat text has no line breaks (they are removed on
 * send), so items are joined with " | ". Stops at the message limit and says how many fit.
 */
export function buildChatMessages(
  entries: readonly HistoryEntry[],
  options: { includeAnswers?: boolean } = {},
): ChatHistoryText {
  const all = items(entries, options.includeAnswers ?? true)
    .map((t) => cleanChatText(t))
    .filter((t) => t !== '');
  const messages: string[] = [];
  let current = '';
  let sent = 0;
  for (const item of all) {
    const pieces = split(item);
    const joined = `${current} | ${item}`;
    if (current && pieces.length === 1 && joined.length <= CHAT_MAX_TEXT) {
      current = joined;
      sent++;
      continue;
    }
    if (messages.length + (current ? 1 : 0) + pieces.length > HISTORY_CHAT_MAX_MESSAGES) break;
    if (current) messages.push(current);
    messages.push(...pieces.slice(0, -1));
    current = pieces[pieces.length - 1] ?? '';
    sent++;
  }
  if (current) messages.push(current);
  return { messages, total: all.length, sent };
}

/** Sends messages one after another through `send`; stops at the first failure (it rejects). */
export async function sendMeetingMessages(
  messages: readonly string[],
  send: (text: string) => Promise<void>,
): Promise<void> {
  for (const message of messages) await send(message);
}
