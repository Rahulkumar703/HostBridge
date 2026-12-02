import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';
import { roomCodeSchema } from './room-code';

describe('room code', () => {
  it('uses a 31-symbol alphabet without look-alike characters', () => {
    expect(ROOM_CODE_ALPHABET).toHaveLength(31);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(31);
    for (const bad of ['0', '1', 'I', 'L', 'O']) {
      expect(ROOM_CODE_ALPHABET).not.toContain(bad);
    }
  });

  it('accepts a valid code', () => {
    const code = ROOM_CODE_ALPHABET.slice(0, ROOM_CODE_LENGTH);
    expect(roomCodeSchema.safeParse(code).success).toBe(true);
  });

  it.each([
    ['too short', 'ABCDEFGHJ'],
    ['too long', 'ABCDEFGHJKM'],
    ['lower case', 'abcdefghjk'],
    ['look-alike character', 'ABCDEFGHJ0'],
    ['symbols', 'ABCDEFGH-J'],
    ['empty', ''],
  ])('rejects %s', (_name, value) => {
    expect(roomCodeSchema.safeParse(value).success).toBe(false);
  });
});
