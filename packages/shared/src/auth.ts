import { z } from 'zod';
import { displayNameSchema } from './api';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Lower-cased and trimmed, so "A@x.com" and "a@x.com" are the same account. */
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/**
 * Length is what matters (NIST guidance): no composition rules. The maximum keeps hashing time
 * and memory bounded.
 */
export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);

export const registerRequestSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/** Sign-in only checks that something was sent; the rules are applied when registering. */
export const loginRequestSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const refreshRequestSchema = z.object({
  refreshToken: z.string().min(20).max(200),
});
export type RefreshRequest = z.infer<typeof refreshRequestSchema>;

export const authUserSchema = z.object({
  id: z.string().uuid(),
  email: z.string(),
  displayName: z.string(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

/** Returned by register, login and refresh. The refresh token is shown only here, never again. */
export const authResponseSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(20),
  user: authUserSchema,
});
export type AuthResponse = z.infer<typeof authResponseSchema>;

export const meResponseSchema = z.object({ user: authUserSchema });
export type MeResponse = z.infer<typeof meResponseSchema>;
