import { createHash } from 'node:crypto';
import { lt, sql } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { clientAddress } from './client-address';
import type { Database } from './db/client';
import { rateLimits } from './db/schema';
import { errorBody } from './routes/errors';

/** A named limit: at most `limit` hits per `windowSeconds` for one subject. */
export interface RateRule {
  name: string;
  limit: number;
  windowSeconds: number;
}

export interface RateResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/** The subject (address, email, ...) is hashed, so the table never holds raw addresses. */
function keyFor(rule: RateRule, subject: string): string {
  const digest = createHash('sha256').update(`rl:${subject}`).digest('hex').slice(0, 32);
  return `${rule.name}:${digest}`;
}

/**
 * Counts one hit in a fixed window kept in Postgres (serverless functions share no memory) and
 * says whether it is still within the limit. One atomic statement, so concurrent requests are
 * counted correctly.
 */
export async function hit(
  db: Database,
  rule: RateRule,
  subject: string,
  now: Date = new Date(),
): Promise<RateResult> {
  const windowMs = rule.windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const [row] = await db
    .insert(rateLimits)
    .values({ key: keyFor(rule, subject), windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateLimits.key, rateLimits.windowStart],
      set: { count: sql`${rateLimits.count} + 1` },
    })
    .returning({ count: rateLimits.count });
  const count = row?.count ?? rule.limit + 1;
  return {
    allowed: count <= rule.limit,
    remaining: Math.max(0, rule.limit - count),
    retryAfterSeconds: Math.max(
      1,
      Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000),
    ),
  };
}

/** Deletes windows older than `olderThanSeconds` (default two days). */
export async function purgeRateLimits(
  db: Database,
  olderThanSeconds = 2 * 24 * 3600,
  now: Date = new Date(),
): Promise<void> {
  await db
    .delete(rateLimits)
    .where(lt(rateLimits.windowStart, new Date(now.getTime() - olderThanSeconds * 1000)));
}

/** The answer for a request over the limit. */
export function rateLimited(c: Context, retryAfterSeconds: number): Response {
  c.header('Retry-After', String(retryAfterSeconds));
  return c.json(errorBody('rate_limited', 'Too many requests. Try again later.'), 429);
}

interface LimitSpec {
  rule: RateRule;
  /** What to count by: the caller's address, or a fixed string for a global limit. */
  by: 'address' | 'global';
}

/**
 * Middleware that applies one or more limits before the route runs. Counts every request, so
 * failed attempts are limited too. With no known address, requests share one "unknown" bucket.
 */
export function rateLimit(
  db: Database,
  trustedHeader: string | null,
  ...specs: LimitSpec[]
): MiddlewareHandler {
  return async (c, next) => {
    const address = clientAddress(c, trustedHeader) ?? 'unknown';
    for (const spec of specs) {
      const result = await hit(db, spec.rule, spec.by === 'global' ? 'all' : address);
      if (!result.allowed) return rateLimited(c, result.retryAfterSeconds);
    }
    // Housekeeping: now and then, remove old windows.
    if (Math.random() < 0.01) void purgeRateLimits(db).catch(() => undefined);
    await next();
  };
}
