/** What the API (or the network) said when a room or call could not start. */
export interface StartFailureInput {
  /** HTTP status; 0 for a network failure. */
  status: number;
  /** API error code, e.g. 'forbidden', 'room_locked', 'rate_limited', 'network'. */
  code: string;
  /** The server's own sentence, used only to tell the two room limits apart. */
  detail?: string;
}

export interface StartFailure {
  message: string;
  /** Offered as a button next to the message. */
  action?: 'manage_rooms';
}

export const ROOM_LIMIT_MESSAGE =
  'You have reached the limit of 3 open rooms. End a room you no longer need, then try again.';
export const DAILY_LIMIT_MESSAGE = 'You have created too many rooms today. Try again tomorrow.';
export const RATE_LIMIT_MESSAGE = 'Too many attempts. Wait a minute, then try again.';
export const LOCKED_MESSAGE = 'This room is locked by its owner.';
export const NETWORK_MESSAGE =
  'Could not reach the service. Check your connection, then try again.';

/**
 * One place that turns a failed room or call start into a clear sentence and, for the open-room
 * limit, a next step. `fallback` is used when nothing specific is known.
 */
export function startFailure(input: StartFailureInput, fallback: string): StartFailure {
  const { status, code, detail = '' } = input;
  if (status === 0 || code === 'network') return { message: NETWORK_MESSAGE };
  if (code === 'too_many_today') return { message: DAILY_LIMIT_MESSAGE };
  if (code === 'too_many_open') return { message: ROOM_LIMIT_MESSAGE, action: 'manage_rooms' };
  if (status === 429 || code === 'rate_limited') return { message: RATE_LIMIT_MESSAGE };
  if (code === 'room_locked') return { message: LOCKED_MESSAGE };
  if (status === 403 && code === 'forbidden') {
    // The API answers both limits with 403 forbidden and a sentence; tell them apart by it.
    if (/today|per day|daily/i.test(detail)) return { message: DAILY_LIMIT_MESSAGE };
    if (/room limit|open rooms/i.test(detail)) {
      return { message: ROOM_LIMIT_MESSAGE, action: 'manage_rooms' };
    }
  }
  return { message: fallback };
}
