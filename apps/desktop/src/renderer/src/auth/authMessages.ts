import type { AuthErrorKind } from './authSession';

/** Plain-language messages for sign-in and registration. */
export function describeAuthError(kind: AuthErrorKind): string {
  switch (kind) {
    case 'wrong_credentials':
      return 'The email or password is not right.';
    case 'email_taken':
      return 'An account could not be created with that email. Try signing in instead.';
    case 'registration_closed':
      return 'New accounts are not being accepted right now.';
    case 'rate_limited':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'invalid_input':
      return 'Check the details and try again. The password needs at least 10 characters.';
    default:
      return 'Could not reach the HostBridge service. Check that it is running, then try again.';
  }
}
