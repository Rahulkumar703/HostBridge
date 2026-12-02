import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { healthResponseSchema } from '@hostbridge/shared';
import type { AppConfig } from './config';
import { errorBody, tokenRoute } from './routes/token';

/** Builds the API. Configuration is passed in so tests can supply their own. */
export function createApp(config: AppConfig): Hono {
  const app = new Hono();

  // Only the desktop app's origins may read responses from a browser context. This is not an
  // access control (other clients ignore CORS); the token route is public by design (D-08).
  app.use(
    '*',
    cors({
      origin: (origin) => (config.allowedOrigins.includes(origin) ? origin : null),
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type'],
      maxAge: 600,
    }),
  );

  app.get('/health', (c) => c.json(healthResponseSchema.parse({ status: 'ok' })));
  app.route('/', tokenRoute(config));

  app.notFound((c) => c.json(errorBody('not_found', 'Not found.'), 404));
  // Generic message only: never echo error details or input to the caller.
  app.onError((_error, c) => c.json(errorBody('server_error', 'Something went wrong.'), 500));

  return app;
}
