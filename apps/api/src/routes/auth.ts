import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  authResponseSchema,
  loginRequestSchema,
  meResponseSchema,
  refreshRequestSchema,
  registerRequestSchema,
} from '@hostbridge/shared';
import { audit } from '../audit';
import { requireAuth, type AuthVariables } from '../auth/middleware';
import { AuthError, findUser, login, logout, refresh, register } from '../auth/service';
import { clientAddress } from '../client-address';
import type { AppConfig } from '../config';
import type { Database } from '../db/client';
import type { Logger } from '../logger';
import { hit, rateLimit, rateLimited, type RateRule } from '../rate-limit';
import { errorBody } from './errors';

const MAX_BODY_BYTES = 4096;

const REGISTER_PER_ADDRESS: RateRule = { name: 'register-ip', limit: 5, windowSeconds: 3600 };
const REGISTER_GLOBAL: RateRule = { name: 'register-all', limit: 60, windowSeconds: 3600 };
const LOGIN_PER_ADDRESS: RateRule = { name: 'login-ip', limit: 20, windowSeconds: 900 };
const LOGIN_PER_EMAIL: RateRule = { name: 'login-email', limit: 10, windowSeconds: 900 };
const REFRESH_PER_ADDRESS: RateRule = { name: 'refresh-ip', limit: 60, windowSeconds: 3600 };

export const AUTH_RATE_RULES = {
  REGISTER_PER_ADDRESS,
  REGISTER_GLOBAL,
  LOGIN_PER_ADDRESS,
  LOGIN_PER_EMAIL,
  REFRESH_PER_ADDRESS,
};

const limitBody = bodyLimit({
  maxSize: MAX_BODY_BYTES,
  onError: (c) => c.json(errorBody('payload_too_large', 'Request too large.'), 413),
});

/** Account routes: register, login, refresh, logout, and who-am-I. */
export function authRoute(config: AppConfig, db: Database, logger: Logger) {
  const route = new Hono<{ Variables: AuthVariables }>();
  const deps = { db, jwtSecret: config.jwtSecret, maxAccounts: config.limits.maxAccounts };
  const proxy = config.trustedProxyHeader;

  async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<unknown> {
    try {
      return await c.req.json();
    } catch {
      return undefined;
    }
  }

  route.post(
    '/auth/register',
    limitBody,
    rateLimit(
      db,
      proxy,
      { rule: REGISTER_PER_ADDRESS, by: 'address' },
      { rule: REGISTER_GLOBAL, by: 'global' },
    ),
    async (c) => {
      const request = registerRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      const address = clientAddress(c, proxy);
      try {
        const response = authResponseSchema.parse(await register(deps, request.data));
        await audit(db, logger, {
          event: 'register',
          actorIdentity: `user:${response.user.id}`,
          address,
        });
        return c.json(response, 201);
      } catch (error) {
        if (error instanceof AuthError) {
          return c.json(errorBody(error.code, error.message), error.status);
        }
        throw error;
      }
    },
  );

  route.post(
    '/auth/login',
    limitBody,
    rateLimit(db, proxy, { rule: LOGIN_PER_ADDRESS, by: 'address' }),
    async (c) => {
      const request = loginRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      const address = clientAddress(c, proxy);
      // Limit guessing against one account no matter where the guesses come from.
      const perEmail = await hit(db, LOGIN_PER_EMAIL, request.data.email);
      if (!perEmail.allowed) return rateLimited(c, perEmail.retryAfterSeconds);
      try {
        const response = authResponseSchema.parse(await login(deps, request.data));
        await audit(db, logger, {
          event: 'login',
          actorIdentity: `user:${response.user.id}`,
          address,
        });
        return c.json(response);
      } catch (error) {
        if (error instanceof AuthError) {
          await audit(db, logger, { event: 'login_failed', address });
          return c.json(errorBody(error.code, error.message), error.status);
        }
        throw error;
      }
    },
  );

  route.post(
    '/auth/refresh',
    limitBody,
    rateLimit(db, proxy, { rule: REFRESH_PER_ADDRESS, by: 'address' }),
    async (c) => {
      const request = refreshRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      const address = clientAddress(c, proxy);
      const outcome = await refresh(deps, request.data.refreshToken);
      if (outcome.kind === 'ok') {
        await audit(db, logger, {
          event: 'refresh',
          actorIdentity: `user:${outcome.response.user.id}`,
          address,
        });
        return c.json(authResponseSchema.parse(outcome.response));
      }
      if (outcome.kind === 'reuse') {
        await audit(db, logger, {
          event: 'refresh_reuse',
          actorIdentity: `user:${outcome.userId}`,
          address,
        });
      }
      return c.json(errorBody('unauthorized', 'Sign in required.'), 401);
    },
  );

  route.post(
    '/auth/logout',
    limitBody,
    rateLimit(db, proxy, { rule: REFRESH_PER_ADDRESS, by: 'address' }),
    async (c) => {
      const request = refreshRequestSchema.safeParse(await readJson(c));
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      const userId = await logout(deps, request.data.refreshToken);
      if (userId) {
        await audit(db, logger, {
          event: 'logout',
          actorIdentity: `user:${userId}`,
          address: clientAddress(c, proxy),
        });
      }
      // Same answer whether or not the token was known.
      return c.body(null, 204);
    },
  );

  route.get('/me', requireAuth(config.jwtSecret), async (c) => {
    const user = await findUser(db, c.get('userId'));
    if (!user) return c.json(errorBody('unauthorized', 'Sign in required.'), 401);
    return c.json(
      meResponseSchema.parse({
        user: { id: user.id, email: user.email, displayName: user.displayName },
      }),
    );
  });

  return route;
}
