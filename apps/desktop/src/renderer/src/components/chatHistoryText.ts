import { cleanMultilineText, CHAT_MAX_TEXT, type HistoryEntry } from '@hostbridge/shared';
import { linesFromHistory } from '../subtitles/subtitleCard';

/**
 * Chat messages have a length limit (CHAT_MAX_TEXT) and others drop more than 5 messages in 5 seconds
 * from one sender (ADR-0015), so at most this many are sent for one saved meeting.
 */
export const HISTORY_CHAT_MAX_MESSAGES = 4;

export interface ChatHistoryText {
  messages: string[];
  /** Lines in the meeting. */
  total: number;
  /** Items that fit in the messages. */
  sent: number;
}

/** What was said, one line per item. */
function items(entries: readonly HistoryEntry[]): string[] {
  return linesFromHistory(entries).map((l) => `${l.speaker}: ${l.text}`);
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
 * Packs a saved meeting into chat messages, one line per item. Stops at the message limit and says
 * how many fit.
 */
export function buildChatMessages(entries: readonly HistoryEntry[]): ChatHistoryText {
  const all = items(entries)
    .map((t) => cleanMultilineText(t))
    .filter((t) => t !== '');
  const messages: string[] = [];
  let current = '';
  let sent = 0;
  for (const item of all) {
    const pieces = split(item);
    const joined = `${current}\n${item}`;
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
