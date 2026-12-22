import { compareIds, type LocalMessage } from '@hostbridge/shared';
import { cardCopyText } from '../../subtitles/subtitleCard';

/** A message that is on the server and still has its content (not pending, not deleted). */
export const isStored = (m: LocalMessage): boolean => m.status === undefined && !m.deleted;

/** Why this message cannot be forwarded, or null when it can. */
export function forwardBlock(m: LocalMessage): string | null {
  if (m.deleted) return 'This message was deleted.';
  if (m.status !== undefined) return 'Wait until it is sent.';
  if (m.kind === 'call_invite') return 'Call invitations cannot be forwarded.';
  if (m.kind === 'subtitle' && !m.subtitle) return 'This message cannot be forwarded.';
  if (m.kind === 'text' && !m.text) return 'This message cannot be forwarded.';
  return null;
}

/** Only your own stored text or subtitle message can be removed for everyone. */
export function canDeleteForEveryone(m: LocalMessage, myId: string): boolean {
  return m.senderId === myId && isStored(m) && m.kind !== 'call_invite';
}

/** Plain text of a message for the clipboard, or null when there is nothing to copy. */
export function copyableText(m: LocalMessage): string | null {
  if (m.deleted || m.kind === 'call_invite') return null;
  if (m.kind === 'subtitle') return m.subtitle ? cardCopyText(m.subtitle).text : null;
  return m.text;
}

/** Oldest first, the order they are forwarded in. Messages still pending are left out. */
export function inSendOrder(messages: readonly LocalMessage[]): LocalMessage[] {
  return messages.filter((m) => m.status === undefined).sort((a, b) => compareIds(a.id, b.id));
}
