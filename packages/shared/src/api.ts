import { z } from 'zod';
import { DISPLAY_NAME_MAX_LENGTH } from './constants';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

/** A name shown to other people in a call. No control characters. */
export const displayNameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(DISPLAY_NAME_MAX_LENGTH, 'Name is too long')
  // No control characters (\p{Cc}) and no invisible formatting characters (\p{Cf}: zero-width,
  // left-to-right and right-to-left overrides), which could be used to impersonate someone.
  // This also rejects emoji joined with a zero-width joiner; plain emoji are fine.
  .regex(/^[^\p{Cc}\p{Cf}]+$/u, 'Name has invalid characters');

/** Body of POST /rooms/:code/token. */
export const tokenRequestSchema = z.object({
  displayName: displayNameSchema,
});

export type TokenRequest = z.infer<typeof tokenRequestSchema>;

/** Response of POST /rooms/:code/token: a LiveKit access token and the server to connect to. */
export const tokenResponseSchema = z.object({
  token: z.string().min(1),
  url: z.string().regex(/^wss?:\/\//, 'Expected a ws:// or wss:// URL'),
});

export type TokenResponse = z.infer<typeof tokenResponseSchema>;

/** Every API error has this shape. Messages are generic on purpose (no enumeration, no echo). */
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.enum([
      'invalid_request',
      'payload_too_large',
      'not_found',
      'server_error',
      'rate_limited',
      'unauthorized',
      'forbidden',
      'conflict',
      /** The owner locked the room: only the owner can still get a token (ADR-0009). */
      'room_locked',
      /** POST /rooms: the account has the maximum of open manual rooms (D-17). */
      'too_many_open',
      /** POST /rooms: the account made the maximum of manual rooms in 24 hours (D-17). */
      'too_many_today',
    ]),
    message: z.string(),
  }),
});

export type ApiError = z.infer<typeof apiErrorSchema>;
