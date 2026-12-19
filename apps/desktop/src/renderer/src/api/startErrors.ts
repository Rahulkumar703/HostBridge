/** Plain-language messages for failures when a room or call is started. Pure, so it is easy to test. */
export interface StartFailure {
  message: string;
  /** An inline button next to the message. */
  action?: 'manage_rooms';
}

export const OPEN_ROOMS_LIMIT_MESSAGE =
  'You have reached the limit of 3 open rooms. End a room you no longer need (Settings, My rooms, End room), then try again.';

/**
 * Maps an API failure (status 0 means the service could not be reached) to a message and next step.
 * The API answers both room limits with 403 "forbidden"; only an explicit "too_many_today" code
 * is shown as the daily limit.
 */
export function describeStartFailure(status: number, code: string | null): StartFailure {
  if (code === 'too_many_today') {
    return { message: 'You have created too many rooms today. Try again tomorrow.' };
  }
  if (code === 'room_locked') {
    return { message: 'This room is locked by its owner. Ask them to unlock it, then try again.' };
  }
  if (code === 'too_many_open' || (status === 403 && code !== 'room_locked')) {
    return { message: OPEN_ROOMS_LIMIT_MESSAGE, action: 'manage_rooms' };
  }
  if (status === 429) {
    return { message: 'Too many attempts. Wait a minute, then try again.' };
  }
  if (status === 401) {
    return { message: 'Your sign-in has ended. Sign in again to continue.' };
  }
  if (status === 0) {
    return { message: 'Could not start the call. Check your connection, then try again.' };
  }
  return { message: 'Could not start the call. Try again in a moment.' };
}

export function describeStartError(error: unknown): StartFailure {
  if (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'ApiError'
  ) {
    const { status, code } = error as { status: number; code: string | null };
    return describeStartFailure(status, code);
  }
  return describeStartFailure(0, null);
}
