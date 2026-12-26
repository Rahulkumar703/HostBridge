import { randomUUID } from 'node:crypto';
import { and, count, eq, isNull, lte } from 'drizzle-orm';
import type { AuthResponse, LoginRequest, RegisterRequest } from '@hostbridge/shared';
import type { Database } from '../db/client';
import { refreshSessions, users } from '../db/schema';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password';
import { hashRefreshToken, newRefreshToken, REFRESH_TTL_SECONDS, signAccessToken } from './tokens';

/** A failure the caller may see. The message is generic on purpose (no enumeration). */
export class AuthError extends Error {
  constructor(
    readonly code: 'unauthorized' | 'forbidden' | 'conflict',
    readonly status: 401 | 403 | 409,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface AuthDeps {
  db: Database;
  jwtSecret: string;
  maxAccounts: number;
}

type DbOrTx = Parameters<Parameters<Database['transaction']>[0]>[0] | Database;

async function startSession(
  deps: AuthDeps,
  executor: DbOrTx,
  user: { id: string; email: string; displayName: string },
  familyId: string,
  now: Date,
): Promise<AuthResponse> {
  const refreshToken = newRefreshToken();
  await executor.insert(refreshSessions).values({
    userId: user.id,
    familyId,
    tokenHash: hashRefreshToken(refreshToken),
    expiresAt: new Date(now.getTime() + REFRESH_TTL_SECONDS * 1000),
  });
  return {
    accessToken: await signAccessToken(deps.jwtSecret, user.id),
    refreshToken,
    user: { id: user.id, email: user.email, displayName: user.displayName },
  };
}

export async function register(
  deps: AuthDeps,
  input: RegisterRequest,
  now: Date = new Date(),
): Promise<AuthResponse> {
  const [total] = await deps.db.select({ value: count() }).from(users);
  if ((total?.value ?? 0) >= deps.maxAccounts) {
    throw new AuthError('forbidden', 403, 'Registration is closed.');
  }
  const passwordHash = await hashPassword(input.password);
  const inserted = await deps.db
    .insert(users)
    .values({ email: input.email, passwordHash, displayName: input.displayName })
    .onConflictDoNothing({ target: users.email })
    .returning({ id: users.id, email: users.email, displayName: users.displayName });
  const user = inserted[0];
  if (!user) throw new AuthError('conflict', 409, 'Could not create the account.');
  return startSession(deps, deps.db, user, randomUUID(), now);
}

export async function login(
  deps: AuthDeps,
  input: LoginRequest,
  now: Date = new Date(),
): Promise<AuthResponse> {
  const [row] = await deps.db.select().from(users).where(eq(users.email, input.email)).limit(1);
  const ok = row
    ? await verifyPassword(row.passwordHash, input.password)
    : await verifyAgainstDummy(input.password);
  if (!row || !ok) throw new AuthError('unauthorized', 401, 'Wrong email or password.');
  return startSession(deps, deps.db, row, randomUUID(), now);
}

export type RefreshOutcome =
  { kind: 'ok'; response: AuthResponse } | { kind: 'invalid' } | { kind: 'reuse'; userId: string };

/**
 * Rotates a refresh token: the presented one is revoked and a new one issued in the same
 * family. Presenting an already revoked token means it may have been stolen, so the whole
 * family is revoked (the real owner must sign in again).
 */
export async function refresh(
  deps: AuthDeps,
  presented: string,
  now: Date = new Date(),
): Promise<RefreshOutcome> {
  return deps.db.transaction(async (tx): Promise<RefreshOutcome> => {
    const [session] = await tx
      .select()
      .from(refreshSessions)
      .where(eq(refreshSessions.tokenHash, hashRefreshToken(presented)))
      .for('update')
      .limit(1);
    if (!session) return { kind: 'invalid' };

    if (session.revokedAt) {
      await tx
        .update(refreshSessions)
        .set({ revokedAt: now })
        .where(
          and(eq(refreshSessions.familyId, session.familyId), isNull(refreshSessions.revokedAt)),
        );
      return { kind: 'reuse', userId: session.userId };
    }
    if (session.expiresAt.getTime() <= now.getTime()) return { kind: 'invalid' };

    const [user] = await tx.select().from(users).where(eq(users.id, session.userId)).limit(1);
    if (!user) return { kind: 'invalid' };

    await tx
      .update(refreshSessions)
      .set({ revokedAt: now })
      .where(eq(refreshSessions.id, session.id));
    return { kind: 'ok', response: await startSession(deps, tx, user, session.familyId, now) };
  });
}

/** Ends the session family of this refresh token. Unknown tokens are ignored (no signal). */
export async function logout(
  deps: AuthDeps,
  presented: string,
  now: Date = new Date(),
): Promise<string | null> {
  const [session] = await deps.db
    .select()
    .from(refreshSessions)
    .where(eq(refreshSessions.tokenHash, hashRefreshToken(presented)))
    .limit(1);
  if (!session) return null;
  await deps.db
    .update(refreshSessions)
    .set({ revokedAt: now })
    .where(and(eq(refreshSessions.familyId, session.familyId), isNull(refreshSessions.revokedAt)));
  return session.userId;
}

/** Every refresh adds a row; an expired one is refused anyway, so it can go. */
export async function purgeExpiredSessions(db: Database, now: Date = new Date()): Promise<void> {
  await db.delete(refreshSessions).where(lte(refreshSessions.expiresAt, now));
}

export async function findUser(db: Database, id: string) {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}
