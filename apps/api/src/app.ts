import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { healthResponseSchema } from '@hostbridge/shared';
import type { AppConfig } from './config';
import type { Database } from './db/client';
import type { Logger } from './logger';
import { authRoute } from './routes/auth';
import { errorBody } from './routes/errors';
import type { LiveKitGateway } from './livekit-gateway';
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
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      maxAge: 600,
    }),
  );

  app.get('/health', (c) => c.json(healthResponseSchema.parse({ status: 'ok' })));
  app.route('/', roomsRoute(config, deps.db, deps.logger, deps.livekit));
  app.route('/', webhookRoute(config, deps.db, deps.logger, deps.livekit));
  app.route('/', authRoute(config, deps.db, deps.logger));

  app.notFound((c) => c.json(errorBody('not_found', 'Not found.'), 404));
  // Generic message only: never echo error details or input to the caller.
  app.onError((error, c) => {
    // Never log the message: database errors can carry the SQL and its parameters (emails, hashes).
    const code = (error.cause as { code?: unknown } | undefined)?.code;
    deps.logger.error(
      { errName: error.name, dbCode: typeof code === 'string' ? code : undefined },
      'unhandled error',
    );
    return c.json(errorBody('server_error', 'Something went wrong.'), 500);
  });

  return app;
}
