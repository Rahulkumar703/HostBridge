import type { MiddlewareHandler } from 'hono';
import type { AuthVariables } from '../auth/middleware';
import { purgeExpiredSessions } from '../auth/service';
import type { Database } from '../db/client';
import { hit, rateLimited, type RateRule } from '../rate-limit';
import { closeRoomChats, purgeOldMessages, retentionDays } from './retention';

/** Per-account limits of the messaging routes (ADR-0025). */
export const DM_RATE_RULES = {
  SEND: { name: 'dm-send', limit: 30, windowSeconds: 60 },
  SEARCH: { name: 'dm-search', limit: 30, windowSeconds: 60 },
  OPEN: { name: 'dm-open', limit: 30, windowSeconds: 60 },
  SYNC: { name: 'dm-sync', limit: 60, windowSeconds: 60 },
  ROOM_SEND: { name: 'dm-room-send', limit: 60, windowSeconds: 60 },
  ROOM_SUBTITLES: { name: 'dm-room-subtitles', limit: 6, windowSeconds: 60 },
  CALL: { name: 'dm-call', limit: 10, windowSeconds: 600 },
} satisfies Record<string, RateRule>;

/**
 * Counts one hit per account (the shared `hit` counts any subject; `rateLimit()` only counts by
 * address). Must run after `requireAuth`. Also now and then removes messages past retention and
 * expired sign-ins.
 */
export function userRateLimit(
  db: Database,
  rule: RateRule,
): MiddlewareHandler<{
  Variables: AuthVariables;
}> {
  return async (c, next) => {
    const result = await hit(db, rule, `user:${c.get('userId')}`);
    if (!result.allowed) return rateLimited(c, result.retryAfterSeconds);
    if (Math.random() < 0.01) {
      void purgeOldMessages(db, retentionDays()).catch(() => undefined);
      void closeRoomChats(db).catch(() => undefined);
      void purgeExpiredSessions(db).catch(() => undefined);
    }
    await next();
  };
}
