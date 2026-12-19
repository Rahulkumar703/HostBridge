import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { healthResponseSchema } from '@hostbridge/shared';
import type { AppConfig } from './config';
import type { Database } from './db/client';
import type { Logger } from './logger';
import { authRoute } from './routes/auth';
import { errorBody } from './routes/errors';
import type { LiveKitGateway } from './livekit-gateway';
import { messagingRoute } from './messaging/route';
import { roomsRoute } from './routes/rooms';
import { webhookRoute } from './routes/webhook';

export interface AppDeps {
  db: Database;
  logger: Logger;
  livekit: LiveKitGateway;
}

/** Builds the API. Configuration is passed in so tests can supply their own. */
export function createApp(config: AppConfig, deps: AppDeps): Hono {
  const app = new Hono();

  // Only the desktop app's origins may read responses from a browser context. This is not an
  // access control (other clients ignore CORS); the token route is public by design (D-08).
  app.use(
    '*',
    cors({
      origin: (origin) => (config.allowedOrigins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );

  // One line per request: route template (never the real path, which holds room codes), status,
  // duration and, for failures, the error code the caller got. No bodies, headers or tokens.
  app.use('*', async (c, next) => {
    const started = Date.now();
    const requestId = crypto.randomUUID().slice(0, 8);
    c.header('x-request-id', requestId);
    await next();
    if (c.req.path === '/health' && c.res.status === 200) return; // keep the log readable
    const fields: Record<string, unknown> = {
      requestId,
      method: c.req.method,
      route: c.req.routePath,
      status: c.res.status,
      ms: Date.now() - started,
    };
    if (c.res.status >= 400) {
      try {
        const body = (await c.res.clone().json()) as { error?: { code?: unknown } };
        if (typeof body.error?.code === 'string') fields['errorCode'] = body.error.code;
      } catch {
        // not a JSON error body
      }
    }
    const level = c.res.status >= 500 ? 'error' : c.res.status >= 400 ? 'warn' : 'debug';
    deps.logger[level](fields, 'request');
  });

  app.get('/health', (c) => c.json(healthResponseSchema.parse({ status: 'ok' })));
  app.route('/', roomsRoute(config, deps.db, deps.logger, deps.livekit));
  app.route('/', webhookRoute(config, deps.db, deps.logger, deps.livekit));
  app.route('/', authRoute(config, deps.db, deps.logger));
  app.route('/m', messagingRoute(config, deps.db, deps.logger, deps.livekit));

  app.notFound((c) => c.json(errorBody('not_found', 'Not found.'), 404));
  // Generic message only: never echo error details or input to the caller.
  app.onError((error, c) => {
    // Never log the message: database errors can carry the SQL and its parameters (emails, hashes).
    const code = (error.cause as { code?: unknown } | undefined)?.code;
    deps.logger.error(
      {
        errName: error.name,
        dbCode: typeof code === 'string' ? code : undefined,
        route: c.req.routePath,
      },
      'unhandled error',
    );
    return c.json(errorBody('server_error', 'Something went wrong.'), 500);
  });

  return app;
}
