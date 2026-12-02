import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { AccessToken, TrackSource } from 'livekit-server-sdk';
import {
  roomCodeSchema,
  TOKEN_TTL_SECONDS,
  tokenRequestSchema,
  tokenResponseSchema,
  type ApiError,
} from '@hostbridge/shared';
import type { AppConfig } from '../config';

const MAX_BODY_BYTES = 1024;

export function errorBody(code: ApiError['error']['code'], message: string): ApiError {
  return { error: { code, message } };
}

/**
 * POST /rooms/:code/token: issues a LiveKit access token for a guest (decision D-08).
 *
 * The token is room-scoped, lives 15 minutes, and lets the holder publish only microphone and
 * camera. No data publishing. There is no rate limit yet (Postgres-backed limiter is M2), so
 * this route must not be exposed to the internet before that.
 */
export function tokenRoute(config: AppConfig): Hono {
  const route = new Hono();

  route.post(
    '/rooms/:code/token',
    // Counts the bytes actually read, so a chunked request without a Content-Length header
    // cannot make the server buffer a large body.
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) => c.json(errorBody('payload_too_large', 'Request too large.'), 413),
    }),
    async (c) => {
      const code = roomCodeSchema.safeParse(c.req.param('code'));
      if (!code.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);

      let body: unknown;
      try {
        body = JSON.parse(await c.req.text());
      } catch {
        return c.json(errorBody('invalid_request', 'Invalid request.'), 400);
      }
      const request = tokenRequestSchema.safeParse(body);
      if (!request.success) return c.json(errorBody('invalid_request', 'Invalid request.'), 400);

      const token = new AccessToken(config.livekit.apiKey, config.livekit.apiSecret, {
        identity: `guest:${crypto.randomUUID()}`,
        name: request.data.displayName,
        ttl: TOKEN_TTL_SECONDS,
      });
      token.addGrant({
        roomJoin: true,
        room: code.data,
        canSubscribe: true,
        canPublish: true,
        canPublishData: false,
        canPublishSources: [TrackSource.MICROPHONE, TrackSource.CAMERA],
      });

      c.header('Cache-Control', 'no-store');
      return c.json(
        tokenResponseSchema.parse({ token: await token.toJwt(), url: config.livekit.url }),
      );
    },
  );

  return route;
}
