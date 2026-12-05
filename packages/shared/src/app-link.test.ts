import { describe, expect, it } from 'vitest';
import { generateRoomCode } from './room-code';
import { buildJoinLink, parseJoinLink } from './app-link';

const code = generateRoomCode();

describe('parseJoinLink', () => {
  it('returns the room code from a join link', () => {
    expect(parseJoinLink(`hostbridge://join/${code}`)).toBe(code);
    expect(parseJoinLink(`hostbridge://join/${code}/`)).toBe(code);
  });

  it('upper-cases a lower-cased code', () => {
    expect(parseJoinLink(`hostbridge://join/${code.toLowerCase()}`)).toBe(code);
  });

  it.each([
    ['another scheme', (c: string) => `https://join/${c}`],
    ['javascript scheme', () => 'javascript:alert(1)'],
    ['another action', (c: string) => `hostbridge://share/${c}`],
    ['upper-case host', (c: string) => `hostbridge://JOIN/${c}`],
    ['user info', (c: string) => `hostbridge://user:pw@join/${c}`],
    ['port', (c: string) => `hostbridge://join:80/${c}`],
    ['query', (c: string) => `hostbridge://join/${c}?autojoin=1`],
    ['fragment', (c: string) => `hostbridge://join/${c}#x`],
    ['extra path', (c: string) => `hostbridge://join/${c}/extra`],
    ['path traversal', () => 'hostbridge://join/../../etc/passwd'],
    ['escaped characters', (c: string) => `hostbridge://join/%41${c.slice(1)}`],
    ['no code', () => 'hostbridge://join/'],
    ['no action', (c: string) => `hostbridge://${c}`],
    ['code too short', (c: string) => `hostbridge://join/${c.slice(1)}`],
    ['code too long', (c: string) => `hostbridge://join/${c}A`],
    ['letter outside the alphabet', (c: string) => `hostbridge://join/I${c.slice(1)}`],
    ['very long link', (c: string) => `hostbridge://join/${c}${'/'.repeat(500)}`],
    ['empty string', () => ''],
  ])('refuses %s', (_name, build) => {
    expect(parseJoinLink(build(code))).toBeNull();
  });

  it.each([undefined, null, 42, {}, [], ['hostbridge://join/x']])('refuses non-string %j', (v) => {
    expect(parseJoinLink(v)).toBeNull();
  });
});

describe('buildJoinLink', () => {
  it('builds a link the strict parser accepts, for the same code', () => {
    const link = buildJoinLink(code);
    expect(link).toBe(`hostbridge://join/${code}`);
    expect(parseJoinLink(link)).toBe(code);
  });

  it('accepts a lower-cased code and refuses anything that is not a room code', () => {
    expect(buildJoinLink(code.toLowerCase())).toBe(`hostbridge://join/${code}`);
    for (const bad of ['', 'abc', `${code}A`, `${code.slice(1)}`, `../${code}`, `${code}/x`]) {
      expect(buildJoinLink(bad)).toBeNull();
    }
  });
});
