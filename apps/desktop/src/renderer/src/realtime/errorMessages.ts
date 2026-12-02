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
      return 'That room code or name was not accepted. Check them and try again.';
    case 'token_unreachable':
      return 'Could not reach the HostBridge service. Check that it is running, then try again.';
    case 'connect_failed':
      return 'Could not connect to the call server. Try again.';
    case 'connection_lost':
      return 'The connection to the call was lost.';
    default:
      return 'Something went wrong. Try again.';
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
