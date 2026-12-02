import { z } from 'zod';
import { roomCodeSchema } from './room-code';

/** Room limits (decision D-11): 8 people per room, at most 3 sharing at once. */
export const ROOM_MAX_PARTICIPANTS = 8;
export const ROOM_MAX_SHARERS = 3;

/** A room lives at most 24 hours (ADR-0009). */
export const ROOM_LIFETIME_SECONDS = 24 * 3600;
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
});
export type ParticipantsResponse = z.infer<typeof participantsResponseSchema>;

/** Body of POST /rooms/:code/remove (owner only). */
export const removeParticipantRequestSchema = z.object({ identity: identitySchema });
export type RemoveParticipantRequest = z.infer<typeof removeParticipantRequestSchema>;
