import type { CallError, ConnectionStatus } from './types';

/** Plain-language messages. Never show a raw error string to the user. */
export function describeError(error: CallError): string {
  const device = error.device === 'camera' ? 'camera' : 'microphone';
  switch (error.kind) {
    case 'permission_denied':
      return `HostBridge is not allowed to use your ${device}. In Windows Settings, open Privacy & security, turn on ${device} access for desktop apps, then try again.`;
    case 'no_device':
      return `No ${device} was found. Plug one in or check that it is enabled, then try again.`;
    case 'device_in_use':
      return device === 'microphone'
        ? 'Your microphone is being used by another app that has taken exclusive control. Close that app or turn off its exclusive mode, then turn the microphone on again.'
        : 'Your camera is in use by another app. Close it, then turn the camera on again.';
    case 'device_lost':
      return `Your ${device} stopped working. It may have been unplugged, or another app may have taken it. Check it, then turn the ${device} on again.`;
    case 'token_rejected':
      return 'That room is not available. Check the code, or ask the owner for a new one.';
    case 'removed':
      return 'The room owner removed you from this room.';
    case 'room_full':
      return 'This room is full. Ask the owner to make space, then try again.';
    case 'room_locked':
      return 'This room is locked by the owner. Ask them to unlock it, then try again.';
    case 'rate_limited':
      return 'Too many attempts. Wait a few minutes, then try again.';
    case 'room_ended':
      return 'The room owner ended this room.';
    case 'signed_out':
      return 'Your sign-in has ended. Sign in again to continue.';
    case 'token_unreachable':
      return 'Could not reach the HostBridge service. Check that it is running, then try again.';
    case 'connect_failed':
      return 'Could not connect to the call server. Try again.';
    case 'connection_lost':
      return 'The connection to the call was lost.';
    case 'too_many_sharers':
      return 'Three people are already sharing their screens. Ask one of them to stop, then try again.';
    case 'watch_limit':
      return 'You can watch two shared screens at a time. Stop watching one to watch another.';
    case 'share_failed':
      return 'Could not start sharing your screen. Try again.';
    case 'share_ended':
      return 'Screen sharing stopped.';
    case 'device_failed':
      return 'Could not switch to that device. It may have been unplugged or be in use by another app. Pick another one and try again.';
    default:
      return 'Something went wrong. Try again.';
  }
}

/** How long a transient device error stays on screen. */
export const DEVICE_ERROR_HIDE_MS = 6000;

/**
 * Camera, microphone and screen-share capture failures. They pass: the person tries again.
 * Connection, room and limit errors are not transient and stay until the person acts.
 */
export function isTransientDeviceError(error: CallError): boolean {
  switch (error.kind) {
    case 'device_lost':
    case 'device_failed':
    case 'share_failed':
    case 'share_ended':
      return true;
    case 'permission_denied':
    case 'no_device':
    case 'device_in_use':
    case 'unknown':
      return error.device !== undefined;
    default:
      return false;
  }
}

export function describeStatus(status: ConnectionStatus): string {
  switch (status) {
    case 'connecting':
      return 'Connecting…';
    case 'reconnecting':
      return 'Connection lost. Reconnecting…';
    case 'connected':
      return 'Connected';
    case 'disconnected':
      return 'Disconnected';
    case 'failed':
      return 'Could not join';
    default:
      return '';
  }
}
