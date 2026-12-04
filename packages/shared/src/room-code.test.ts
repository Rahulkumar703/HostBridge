import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from './constants';
import { formatRoomCode, generateRoomCode, plainRoomCode, roomCodeSchema } from './room-code';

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

describe('generateRoomCode', () => {
  it('produces valid codes with the real random source', () => {
    for (let i = 0; i < 200; i++) {
      expect(roomCodeSchema.safeParse(generateRoomCode()).success).toBe(true);
    }
  });

  it('produces different codes', () => {
    const codes = new Set(Array.from({ length: 500 }, () => generateRoomCode()));
    expect(codes.size).toBe(500);
  });

  it('maps bytes to symbols and skips biased high bytes (rejection sampling)', () => {
    // 248 = 31 * 8 is the first rejected value, so 248, 255 and 250 are skipped. Accepted bytes
    // 0, 30, 31, 247, 1, 2, 3, 4, 5, 6 map (byte mod 31) to indexes 0, 30, 0, 30, 1..6.
    const bytes = [248, 255, 0, 30, 31, 247, 250, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
    const code = generateRoomCode(() => Uint8Array.from(bytes));
    expect(code).toBe('2Z2Z345678');
  });

  it('asks for more random bytes when too many are rejected', () => {
    let calls = 0;
    const code = generateRoomCode((length) => {
      calls++;
      // First call: all rejected. Later calls: all accepted.
      return new Uint8Array(length).fill(calls === 1 ? 255 : 5);
    });
    expect(calls).toBe(2);
    expect(code).toBe(ROOM_CODE_ALPHABET.charAt(5).repeat(ROOM_CODE_LENGTH));
  });

  it('uses every symbol about equally often (sanity check, not a proof)', () => {
    const counts = new Map<string, number>();
    const total = 6200 * ROOM_CODE_LENGTH; // 62,000 symbols, expected 2,000 each
    for (let i = 0; i < 6200; i++) {
      for (const ch of generateRoomCode()) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    expect(counts.size).toBe(31);
    const expected = total / 31;
    for (const count of counts.values()) {
      expect(count).toBeGreaterThan(expected * 0.85);
      expect(count).toBeLessThan(expected * 1.15);
    }
  });

  it('fails clearly when no secure random source exists', () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
    Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true });
    try {
      expect(() => generateRoomCode()).toThrow('No secure random source');
    } finally {
      if (original) Object.defineProperty(globalThis, 'crypto', original);
    }
  });
});

describe('room code display (3-4-3, like Meet)', () => {
  it('groups a full code with two hyphens', () => {
    expect(formatRoomCode('RERWSNVQ5B')).toBe('RER-WSNV-Q5B');
  });

  it('groups a partly typed code as far as it goes', () => {
    expect(formatRoomCode('')).toBe('');
    expect(formatRoomCode('RE')).toBe('RE');
    expect(formatRoomCode('RERW')).toBe('RER-W');
    expect(formatRoomCode('RERWSNV')).toBe('RER-WSNV');
    expect(formatRoomCode('RERWSNVQ')).toBe('RER-WSNV-Q');
  });

  it('accepts what people paste: hyphens, spaces, lower case', () => {
    expect(formatRoomCode('rer-wsnv-q5b')).toBe('RER-WSNV-Q5B');
    expect(formatRoomCode(' rer wsnv q5b ')).toBe('RER-WSNV-Q5B');
  });

  it('a displayed code goes back to the plain code the API wants, and is valid', () => {
    for (let i = 0; i < 20; i++) {
      const code = generateRoomCode();
      const shown = formatRoomCode(code);
      expect(shown).toMatch(/^[A-Z0-9]{3}-[A-Z0-9]{4}-[A-Z0-9]{3}$/);
      expect(plainRoomCode(shown)).toBe(code);
      expect(roomCodeSchema.safeParse(plainRoomCode(shown)).success).toBe(true);
    }
  });

  it('keeps a too-long code visibly too long, so it is still refused', () => {
    expect(formatRoomCode('RERWSNVQ5BX')).toBe('RER-WSNV-Q5BX');
    expect(roomCodeSchema.safeParse(plainRoomCode('RER-WSNV-Q5BX')).success).toBe(false);
  });
});
