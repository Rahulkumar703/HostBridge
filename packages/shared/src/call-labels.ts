export type CallLabelMedia = 'voice' | 'video' | null | undefined;
export type CallLabelState = 'ringing' | 'missed';

/** Shared wording for a call entry in a chat or a conversation preview. */
export function callTitle(media: CallLabelMedia, state: CallLabelState): string {
  const video = media === 'video';
  if (state === 'missed') return video ? 'Missed video call' : 'Missed call';
  return video ? 'Video call' : 'Voice call';
}
