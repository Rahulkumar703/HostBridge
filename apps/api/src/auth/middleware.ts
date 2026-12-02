import type { MiddlewareHandler } from 'hono';
import { errorBody } from '../routes/errors';
import { verifyAccessToken } from './tokens';

export interface AuthVariables {
  userId: string;
}

/** Requires `Authorization: Bearer <access token>` and sets `userId`. Nothing else is trusted. */
export function requireAuth(jwtSecret: string): MiddlewareHandler<{ Variables: AuthVariables }> {
  return async (c, next) => {
    const header = c.req.header('authorization') ?? '';
    const match = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(header);
    const userId = match?.[1] ? await verifyAccessToken(jwtSecret, match[1]) : null;
    if (!userId) return c.json(errorBody('unauthorized', 'Sign in required.'), 401);
    c.set('userId', userId);
    await next();
  };
}
