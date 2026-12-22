import { inCallChatTarget, type InCallChatTarget } from '@hostbridge/shared';

export const NOTICE_SIGNED_IN = 'Messages from signed-in users are saved until the room closes.';
export const NOTICE_GUEST = 'Guest messages are not saved';

/** Guests chat live only; signed-in users also send each message to the server to be saved. */
export function saveTarget(signedIn: boolean): InCallChatTarget {
  return inCallChatTarget({
    originConversationId: null,
    senderIsOriginMember: false,
    accountParticipantCount: 1,
    thirdJoined: false,
    hasRoomChat: false,
    senderIsGuest: !signedIn,
  });
}

export const chatNotice = (signedIn: boolean): string =>
  saveTarget(signedIn) === 'live-only' ? NOTICE_GUEST : NOTICE_SIGNED_IN;

/** The line shown in the call chat when saving a message failed. */
export function describeSaveFailure(status: number): string {
  if (status === 403) return 'The chat is closed. Your message was not saved.';
  if (status === 429) return 'Too many messages. Your message was not saved.';
  return 'Your message could not be saved.';
}

/** Network errors (status 0) and server errors are worth another try; client errors are not. */
export const isRetryable = (status: number): boolean => status === 0 || status >= 500;

/** Run `fn`, retrying after each delay. The same client id makes a retry safe. */
export async function sendWithRetry(
  fn: () => Promise<void>,
  options: {
    delaysMs?: readonly number[];
    sleep?: (ms: number) => Promise<void>;
    statusOf?: (e: unknown) => number;
  } = {},
): Promise<void> {
  const delays = options.delaysMs ?? [500, 1500];
  const sleep = options.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const statusOf = options.statusOf ?? ((e) => (e as { status?: number } | null)?.status ?? 0);
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (e) {
      const delay = delays[attempt];
      if (delay === undefined || !isRetryable(statusOf(e))) throw e;
      await sleep(delay);
    }
  }
}
