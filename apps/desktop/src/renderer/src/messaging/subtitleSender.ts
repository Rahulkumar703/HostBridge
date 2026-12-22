import { newClientId, type RoomMessageResponse, type SubtitleCard } from '@hostbridge/shared';
import { ApiError } from '../api/apiClient';
import type { MessagingApi } from '../api/messagingClient';

/** Waits before each new attempt after a network error (same client id every time). */
export const SUBTITLE_RETRY_DELAYS_MS = [500, 1500] as const;

export type SubtitleSendResult =
  | {
      ok: true;
      /** Everyone connected saw it at once (the live packet was published). */
      live: boolean;
    }
  | {
      ok: false;
      /** A plain sentence with the next step. */
      message: string;
      /** The live copy went out even though saving failed. */
      live: boolean;
    };

/** What the UI needs to send subtitles. `null` where it must not be offered (guests, signed out). */
export interface SubtitleSender {
  /** True when a card for this room can also be published live (you are connected to that room). */
  isLive(code: string): boolean;
  send(code: string, card: SubtitleCard): Promise<SubtitleSendResult>;
}

export interface SubtitleSenderDeps {
  api: Pick<MessagingApi, 'sendRoomSubtitles'>;
  getAccessToken(): Promise<string | null>;
  refreshAccessToken?(): Promise<string | null>;
  /** The live publisher while connected to the room with this code, else null. */
  publisherFor(code: string): ((card: SubtitleCard, clientId: string) => Promise<boolean>) | null;
  /** Hands the stored copy to the message store so it shows in the chat at once. */
  adopt?(result: RoomMessageResponse): void;
  retryDelaysMs?: readonly number[];
  wait?(ms: number): Promise<void>;
}

const NOT_SAVED = ' Others in the call saw it, but it was not saved.';

function failureText(status: number): string {
  switch (status) {
    case 401:
      return 'Your sign-in ended. Sign in again to send subtitles.';
    case 403:
      return 'You cannot send here: the owner closed the chat, or you are no longer in this room.';
    case 404:
    case 410:
      return 'This room has closed, so subtitles cannot be sent to it.';
    case 409:
      return 'These subtitles could not be sent as they are. Select them again and try once more.';
    case 413:
      return 'These subtitles are too long. Choose fewer lines.';
    case 429:
      return 'You are sending too fast. Wait a minute and try again.';
    default:
      return 'Could not reach the service. Check your connection and try again.';
  }
}

/**
 * Sends a card: first the live packet (everyone connected sees it at once, guests included, only
 * while you are connected to that room), then the stored copy. The stored copy is retried with the
 * same client id on network errors, so a retry never makes a duplicate (ADR-0030).
 */
export function createSubtitleSender(deps: SubtitleSenderDeps): SubtitleSender {
  const delays = deps.retryDelaysMs ?? SUBTITLE_RETRY_DELAYS_MS;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  return {
    isLive: (code) => deps.publisherFor(code) !== null,
    async send(code, card) {
      const clientId = newClientId();
      const publish = deps.publisherFor(code);
      let live = false;
      if (publish) {
        try {
          live = await publish(card, clientId);
        } catch {
          live = false;
        }
      }
      let refreshed = false;
      for (let attempt = 0; ; attempt++) {
        try {
          const token = await deps.getAccessToken();
          if (!token) return { ok: false, message: failureText(401), live };
          const result = await deps.api.sendRoomSubtitles(token, code, clientId, card);
          deps.adopt?.(result);
          return { ok: true, live };
        } catch (error) {
          const status = error instanceof ApiError ? error.status : 0;
          if (status === 401 && !refreshed && deps.refreshAccessToken) {
            refreshed = true;
            const fresh = await deps.refreshAccessToken().catch(() => null);
            if (fresh) {
              attempt -= 1;
              continue;
            }
          }
          const delay = status === 0 || status >= 500 ? delays[attempt] : undefined;
          if (delay === undefined) {
            return { ok: false, message: failureText(status) + (live ? NOT_SAVED : ''), live };
          }
          await wait(delay);
        }
      }
    },
  };
}
