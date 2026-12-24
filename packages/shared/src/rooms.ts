import { z } from 'zod';
import { roomCodeSchema } from './room-code';

/** Room limits (decision D-11): 8 people per room, at most 3 sharing at once. */
export const ROOM_MAX_PARTICIPANTS = 8;
export const ROOM_MAX_SHARERS = 3;

/**
 * A room lives 24 hours from its creation or from the owner's last join, whichever is later
 * (ADR-0009, amended 2026-12-24).
 */
export const ROOM_LIFETIME_SECONDS = 24 * 3600;
/** However often the owner joins, a room never lives longer than this from its creation. */
export const ROOM_MAX_LIFETIME_SECONDS = 7 * 24 * 3600;
/** After the last person leaves, a room stays open this long, then expires. */
export const ROOM_EMPTY_GRACE_SECONDS = 2 * 3600;

/** LiveKit identities are `user:<uuid>` for accounts and `guest:<uuid>` for guests. */
export const identitySchema = z.string().regex(/^(user|guest):[0-9a-f-]{36}$/, 'Invalid identity');

/** Response of POST /rooms. */
export const createRoomResponseSchema = z.object({
  code: roomCodeSchema,
  expiresAt: z.string(),
});
export type CreateRoomResponse = z.infer<typeof createRoomResponseSchema>;

/** One of the caller's open rooms in GET /rooms. */
export const myRoomSchema = z.object({
  code: roomCodeSchema,
  expiresAt: z.string(),
  createdAt: z.string(),
});
export type MyRoom = z.infer<typeof myRoomSchema>;

/** Response of GET /rooms: the caller's open rooms, newest first. */
export const myRoomsResponseSchema = z.array(myRoomSchema);

export const participantSchema = z.object({
  identity: identitySchema,
  name: z.string(),
});
export type Participant = z.infer<typeof participantSchema>;

/** Response of GET /rooms/:code/participants (owner only). */
export const participantsResponseSchema = z.object({
  participants: z.array(participantSchema),
  /** The owner locked the room: nobody but the owner can join (ADR-0009). */
  locked: z.boolean(),
  /** The owner closed the chat: only the owner can send messages (ADR-0015). */
  chatClosed: z.boolean(),
});
export type ParticipantsResponse = z.infer<typeof participantsResponseSchema>;

/** Body of POST /rooms/:code/lock (owner only). */
export const lockRoomRequestSchema = z.strictObject({ locked: z.boolean() });
export type LockRoomRequest = z.infer<typeof lockRoomRequestSchema>;

/** Body of POST /rooms/:code/chat (owner only). */
export const chatClosedRequestSchema = z.strictObject({ closed: z.boolean() });
export type ChatClosedRequest = z.infer<typeof chatClosedRequestSchema>;

/**
 * Body of POST /rooms/:code/microphone (owner only). `allowed: false` mutes the microphone of the
 * person (or of everyone but the owner) and forbids publishing one until allowed again. Allowing
 * only gives the right back: it never switches a microphone on (privacy).
 */
export const microphoneRequestSchema = z.strictObject({
  identity: identitySchema.optional(),
  allowed: z.boolean(),
});
export type MicrophoneRequest = z.infer<typeof microphoneRequestSchema>;

/**
 * Body of POST /rooms/:code/camera (owner only). `allowed: false` stops the camera of the person
 * (or of everyone but the owner) and forbids publishing one until allowed again.
 */
export const cameraRequestSchema = z.strictObject({
  identity: identitySchema.optional(),
  allowed: z.boolean(),
});
export type CameraRequest = z.infer<typeof cameraRequestSchema>;

/** Body of POST /rooms/:code/remove (owner only). */
export const removeParticipantRequestSchema = z.object({ identity: identitySchema });
export type RemoveParticipantRequest = z.infer<typeof removeParticipantRequestSchema>;
