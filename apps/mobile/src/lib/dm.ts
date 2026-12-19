import {
  CALL_RING_SECONDS,
  DM_SEARCH_MIN_CHARS,
  DM_UNREAD_CAP,
  type Conversation,
  type DmMessage,
} from '@hostbridge/shared';

/** A message as the phone shows it: server messages plus ones still being sent. */
export type LocalMessage = DmMessage & { status?: 'sending' | 'failed' };

/** Compare two message ids (decimal strings of up to 19 digits) without big numbers. */
export function compareIds(a: string, b: string): number {
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** The highest real message id, or "0". Pending messages carry no server id and are skipped. */
export function maxMessageId(messages: readonly LocalMessage[], start = '0'): string {
  let max = start;
  for (const m of messages) {
    if (m.status === undefined && compareIds(m.id, max) > 0) max = m.id;
  }
  return max;
}

/** A random v4 id for clientId. Hermes may lack crypto.randomUUID, so fall back to Math.random. */
export function newClientId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    return (ch === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/** A message that is on the phone only, waiting for the server. */
export function pendingMessage(
  conversationId: string,
  senderId: string,
  text: string,
): LocalMessage {
  const clientId = newClientId();
  return {
    id: `local-${clientId}`,
    conversationId,
    senderId,
    kind: 'text',
    text,
    roomCode: null,
    callMedia: null,
    clientId,
    createdAt: new Date().toISOString(),
    status: 'sending',
  };
}

/**
 * Merge new server messages into a list (newest first). Duplicates are dropped by id, and a
 * pending message is replaced by its confirmed copy (same clientId). Still-pending ones stay on top.
 */
export function mergeMessages(
  existing: readonly LocalMessage[],
  incoming: readonly DmMessage[],
): LocalMessage[] {
  const confirmed = new Map<string, LocalMessage>();
  const pending: LocalMessage[] = [];
  for (const m of existing) {
    if (m.status === undefined) confirmed.set(m.id, m);
    else pending.push(m);
  }
  for (const m of incoming) confirmed.set(m.id, m);
  const clientIds = new Set<string>();
  for (const m of confirmed.values()) clientIds.add(m.clientId);
  const stillPending = pending
    .filter((m) => !clientIds.has(m.clientId))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const sorted = [...confirmed.values()].sort((a, b) => compareIds(b.id, a.id));
  return [...stillPending, ...sorted];
}

/** Put a confirmed copy of a sent message into the list (replaces its pending twin). */
export function confirmMessage(list: readonly LocalMessage[], message: DmMessage): LocalMessage[] {
  return mergeMessages(list, [message]);
}

export function markFailed(list: readonly LocalMessage[], clientId: string): LocalMessage[] {
  return list.map((m) => (m.clientId === clientId && m.status ? { ...m, status: 'failed' } : m));
}

export function markSending(list: readonly LocalMessage[], clientId: string): LocalMessage[] {
  return list.map((m) => (m.clientId === clientId && m.status ? { ...m, status: 'sending' } : m));
}

const sortKey = (c: Conversation) => c.lastMessageAt ?? c.createdAt;

/** Merge changed conversations into the list; the most recent conversation comes first. */
export function mergeConversations(
  existing: readonly Conversation[],
  updates: readonly Conversation[],
): Conversation[] {
  const map = new Map(existing.map((c) => [c.id, c]));
  for (const c of updates) map.set(c.id, c);
  return [...map.values()].sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
}

export function totalUnread(list: readonly Conversation[]): number {
  return list.reduce((sum, c) => sum + c.unread, 0);
}

/** "99+" for big counts, "" for none. */
export function unreadLabel(count: number): string {
  if (count <= 0) return '';
  return count >= DM_UNREAD_CAP ? `${DM_UNREAD_CAP}+` : String(count);
}

/** Open conversation: mark the newest incoming message read. Null when nothing new. */
export function lastIncomingId(messages: readonly LocalMessage[], myId: string): string | null {
  for (const m of messages) {
    if (m.status === undefined && m.senderId !== myId) return m.id;
  }
  return null;
}

export type CallInviteState = 'ringing' | 'missed';

/** An invitation rings for CALL_RING_SECONDS, then shows as a missed call. */
export function callInviteState(message: DmMessage, now: number): CallInviteState {
  const age = (now - Date.parse(message.createdAt)) / 1000;
  return age < CALL_RING_SECONDS ? 'ringing' : 'missed';
}

export type ChatRow =
  | { type: 'message'; key: string; message: LocalMessage }
  | { type: 'date'; key: string; label: string };

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() &&
  a.getMonth() === b.getMonth() &&
  a.getDate() === b.getDate();

export function dayLabel(date: Date, now: Date): string {
  if (sameDay(date, now)) return 'Today';
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Yesterday';
  return date.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * Rows for an inverted list (newest first). In an inverted list the date label sits after the
 * oldest message of that day in the array.
 */
export function buildRows(messages: readonly LocalMessage[], now: Date): ChatRow[] {
  const rows: ChatRow[] = [];
  messages.forEach((m, i) => {
    rows.push({ type: 'message', key: m.id, message: m });
    const day = new Date(m.createdAt);
    const older = messages[i + 1];
    if (!older || !sameDay(day, new Date(older.createdAt))) {
      rows.push({ type: 'date', key: `date-${day.toDateString()}`, label: dayLabel(day, now) });
    }
  });
  return rows;
}

/** Short time for a list row: clock today, "Yesterday", or a short date. */
export function listTime(iso: string | null, now: Date): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (sameDay(d, now)) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const label = dayLabel(d, now);
  return label === 'Yesterday'
    ? label
    : d.toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export const POLL_CHAT_MS = 3000;
export const POLL_LIST_MS = 10_000;
const BACKOFF_MAX_MS = 60_000;

/** Wait before the next poll: the normal interval, doubled for every failure in a row, capped. */
export function nextPollDelay(baseMs: number, failures: number): number {
  if (failures <= 0) return baseMs;
  return Math.min(baseMs * 2 ** Math.min(failures, 10), BACKOFF_MAX_MS);
}

export const SEARCH_DEBOUNCE_MS = 350;

/** Search only with enough characters (server rule), ignoring spaces around. */
export function searchQuery(raw: string): string | null {
  const q = raw.trim();
  return q.length >= DM_SEARCH_MIN_CHARS ? q : null;
}
