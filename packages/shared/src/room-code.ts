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

/**
 * A code as it is shown to people, in groups of 3, 4 and 3 like Google Meet: `RERWSNVQ5B` becomes
 * `RER-WSNV-Q5B`. Display only: the API always gets the plain code (see `plainRoomCode`). Anything
 * that is not a letter or digit is ignored, and a partly typed code is grouped as far as it goes.
 */
export function formatRoomCode(input: string): string {
  const code = plainRoomCode(input);
  return [code.slice(0, 3), code.slice(3, 7), code.slice(7)]
    .filter((part) => part !== '')
    .join('-');
}

/** The code as the API wants it: upper case, no hyphens, spaces or other marks. */
export function plainRoomCode(input: string): string {
  return input.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}
