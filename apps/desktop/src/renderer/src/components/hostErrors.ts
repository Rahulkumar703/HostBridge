import { ApiError } from '../api/apiClient';

/**
 * A plain message for a failed host action (microphone, camera, lock, remove). The generic "check your
 * connection" text is only for when the service really could not be reached (status 0).
 */
export function hostActionMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 0)
      return 'Could not reach the service. Check your connection, then try again.';
    if (error.status === 401) return 'Your sign-in ended. Sign in again, then try again.';
    if (error.status === 403 || error.status === 404) {
      return 'Only the host of a live room can do that. The room may have ended.';
    }
    if (error.status === 400) return 'That change is not allowed.';
    if (error.status === 429) return 'Too many changes at once. Wait a moment, then try again.';
  }
  if (error instanceof Error && error.message === 'signed out') {
    return 'Your sign-in ended. Sign in again, then try again.';
  }
  return 'Could not reach the room. Try again in a moment.';
}
