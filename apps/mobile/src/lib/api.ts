import {
  authResponseSchema,
  createRoomResponseSchema,
  cameraRequestSchema,
  chatClosedRequestSchema,
  lockRoomRequestSchema,
  microphoneRequestSchema,
  myRoomsResponseSchema,
  participantsResponseSchema,
  removeParticipantRequestSchema,
  tokenResponseSchema,
  type AuthResponse,
  type CreateRoomResponse,
  type MyRoom,
  type ParticipantsResponse,
  type TokenResponse,
} from '@hostbridge/shared';
import type { z } from 'zod';
import { permissionBody } from './roomControls';

/** An API failure with a short, safe message for the screen. */
export class ApiFailure extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 0,
    /** The server's own sentence (not shown as is; used to tell failures apart). */
    readonly detail = '',
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 10_000;

export async function call<T>(
  apiUrl: string,
  path: string,
  schema: z.ZodType<T> | null,
  init: { method?: string; body?: unknown; accessToken?: string } = {},
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${apiUrl}${path}`, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: {
        ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(init.accessToken ? { Authorization: `Bearer ${init.accessToken}` } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: controller.signal,
    });
  } catch {
    throw new ApiFailure('network', 'Cannot reach the server. Is Tailscale on?');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    let code = 'server_error';
    let detail = '';
    try {
      const body = (await response.json()) as { error?: { code?: string; message?: string } };
      code = body.error?.code ?? code;
      detail = body.error?.message ?? '';
    } catch {
      /* keep the generic code */
    }
    throw new ApiFailure(code, messageFor(code, response.status), response.status, detail);
  }
  if (schema === null) return undefined as T;
  return schema.parse(await response.json());
}

function messageFor(code: string, status: number): string {
  switch (code) {
    case 'unauthorized':
      return 'Sign in required, or the details are wrong.';
    case 'not_found':
      return 'That room was not found or has ended.';
    case 'room_locked':
      return 'This room is locked by the owner.';
    case 'conflict':
      return status === 409 ? 'This room is full, or the email is already used.' : 'Conflict.';
    case 'forbidden':
      return 'Not allowed.';
    case 'rate_limited':
      return 'Too many tries. Wait a minute.';
    case 'invalid_request':
      return 'Check the details and try again.';
    default:
      return 'Something went wrong on the server.';
  }
}

export const api = {
  login: (apiUrl: string, email: string, password: string): Promise<AuthResponse> =>
    call(apiUrl, '/auth/login', authResponseSchema, { body: { email, password } }),
  register: (
    apiUrl: string,
    email: string,
    password: string,
    displayName: string,
  ): Promise<AuthResponse> =>
    call(apiUrl, '/auth/register', authResponseSchema, {
      body: { email, password, displayName },
    }),
  refresh: (apiUrl: string, refreshToken: string): Promise<AuthResponse> =>
    call(apiUrl, '/auth/refresh', authResponseSchema, { body: { refreshToken } }),
  logout: (apiUrl: string, refreshToken: string): Promise<void> =>
    call(apiUrl, '/auth/logout', null, { body: { refreshToken } }),
  myRooms: (apiUrl: string, accessToken: string): Promise<MyRoom[]> =>
    call(apiUrl, '/rooms', myRoomsResponseSchema, { accessToken }),
  createRoom: (apiUrl: string, accessToken: string): Promise<CreateRoomResponse> =>
    call(apiUrl, '/rooms', createRoomResponseSchema, { method: 'POST', body: {}, accessToken }),
  roomToken: (
    apiUrl: string,
    code: string,
    displayName: string,
    accessToken?: string,
  ): Promise<TokenResponse> =>
    call(apiUrl, `/rooms/${code}/token`, tokenResponseSchema, {
      body: { displayName },
      accessToken,
    }),
  /** Owner only: who is in the room and the two room locks. */
  roomParticipants: (
    apiUrl: string,
    accessToken: string,
    code: string,
  ): Promise<ParticipantsResponse> =>
    call(apiUrl, `/rooms/${code}/participants`, participantsResponseSchema, { accessToken }),
  setRoomLocked: (apiUrl: string, accessToken: string, code: string, locked: boolean) =>
    call(apiUrl, `/rooms/${code}/lock`, null, {
      body: lockRoomRequestSchema.parse({ locked }),
      accessToken,
    }),
  setChatClosed: (apiUrl: string, accessToken: string, code: string, closed: boolean) =>
    call(apiUrl, `/rooms/${code}/chat`, null, {
      body: chatClosedRequestSchema.parse({ closed }),
      accessToken,
    }),
  /** `identity` absent: everyone but the owner. */
  setMicrophoneAllowed: (
    apiUrl: string,
    accessToken: string,
    code: string,
    allowed: boolean,
    identity?: string,
  ) =>
    call(apiUrl, `/rooms/${code}/microphone`, null, {
      body: microphoneRequestSchema.parse(permissionBody(allowed, identity)),
      accessToken,
    }),
  setCameraAllowed: (
    apiUrl: string,
    accessToken: string,
    code: string,
    allowed: boolean,
    identity?: string,
  ) =>
    call(apiUrl, `/rooms/${code}/camera`, null, {
      body: cameraRequestSchema.parse(permissionBody(allowed, identity)),
      accessToken,
    }),
  removeParticipant: (apiUrl: string, accessToken: string, code: string, identity: string) =>
    call(apiUrl, `/rooms/${code}/remove`, null, {
      body: removeParticipantRequestSchema.parse({ identity }),
      accessToken,
    }),
  endRoom: (apiUrl: string, accessToken: string, code: string) =>
    call(apiUrl, `/rooms/${code}/end`, null, { method: 'POST', accessToken }),
};
