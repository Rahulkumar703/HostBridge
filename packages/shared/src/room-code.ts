import { z } from 'zod';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';

const pattern = new RegExp(`^[${ROOM_CODE_ALPHABET}]{${ROOM_CODE_LENGTH}}$`);

/** A room code as typed by a user or found in an app link. Upper case only. */
export const roomCodeSchema = z.string().regex(pattern, 'Invalid room code');

export type RoomCode = z.infer<typeof roomCodeSchema>;

/** Source of random bytes. The default is the Web Crypto API (browsers, Electron, Node 24). */
export type RandomBytes = (length: number) => Uint8Array;

const webCryptoBytes: RandomBytes = (length) => {
  const webCrypto = (globalThis as { crypto?: { getRandomValues(array: Uint8Array): Uint8Array } })
    .crypto;
  if (!webCrypto) throw new Error('No secure random source available');
  return webCrypto.getRandomValues(new Uint8Array(length));
};

/**
 * Generates a room code with a secure random source. Uses rejection sampling so every symbol
 * is equally likely (256 is not a multiple of 31, so the highest byte values are skipped).
 */
export function generateRoomCode(randomBytes: RandomBytes = webCryptoBytes): RoomCode {
  const symbols = ROOM_CODE_ALPHABET.length;
  const limit = 256 - (256 % symbols);
  let code = '';
  while (code.length < ROOM_CODE_LENGTH) {
    for (const byte of randomBytes(ROOM_CODE_LENGTH * 2)) {
      if (byte < limit && code.length < ROOM_CODE_LENGTH) {
        code += ROOM_CODE_ALPHABET.charAt(byte % symbols);
      }
    }
  }
  return code;
}
