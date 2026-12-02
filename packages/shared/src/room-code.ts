import { z } from 'zod';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';

const pattern = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** A room code as typed by a user or found in an app link. Upper case only. */
export const roomCodeSchema = z.string().regex(pattern, 'Invalid room code');

export type RoomCode = z.infer<typeof roomCodeSchema>;
