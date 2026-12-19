import type { AnyConversation, DmPeer } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import { knownPeerIds, newPeople } from './chatSearch';

const p = (id: string): DmPeer => ({ id, displayName: id }) as DmPeer;

describe('chat search people', () => {
  it('knows direct peers and skips rooms', () => {
    const list = [
      { kind: 'direct', peer: p('a') },
      { kind: 'room', id: 'r' },
    ] as unknown as AnyConversation[];
    expect([...knownPeerIds(list)]).toEqual(['a']);
  });
  it('hides yourself and people with a conversation', () => {
    expect(newPeople([p('a'), p('b'), p('me')], new Set(['a']), 'me').map((u) => u.id)).toEqual([
      'b',
    ]);
  });
});
