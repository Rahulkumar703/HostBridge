import { describe, expect, it } from 'vitest';
import { createPresence, ONLINE_MS } from './presence';

describe('presence', () => {
  it('counts somebody as online until they have been quiet for a while', () => {
    let time = 1000;
    const presence = createPresence(() => time);
    expect(presence.online()).toEqual([]);
    presence.seen('ana');
    time += ONLINE_MS;
    presence.seen('bob');
    expect(presence.online()).toEqual(['ana', 'bob']);
    time += 1;
    expect(presence.online()).toEqual(['bob']);
    presence.seen('ana');
    expect(presence.online()).toEqual(['bob', 'ana']);
  });
});
