import { ROOM_CODE_LENGTH, type AnyConversation } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import { filterConversations } from './chatSearch';
import { codeForApi, codeInputText } from './roomCodeInput';
import { insertAtCursor, pushRecent } from './textEdit';

describe('insertAtCursor', () => {
  it('inserts in the middle and moves the cursor after it', () => {
    const r = insertAtCursor('helloworld', { start: 5, end: 5 }, '😀');
    expect(r.text).toBe('hello😀world');
    expect(r.selection).toEqual({ start: 7, end: 7 });
  });
  it('replaces a selection', () => {
    expect(insertAtCursor('abcdef', { start: 1, end: 4 }, '!').text).toBe('a!ef');
  });
  it('clamps a stale cursor and respects the length limit', () => {
    expect(insertAtCursor('ab', { start: 99, end: 99 }, 'x').text).toBe('abx');
    expect(insertAtCursor('abc', { start: 3, end: 3 }, 'xyz', 4).text).toBe('abc');
  });
});

describe('pushRecent', () => {
  it('puts the newest first without duplicates and caps the list', () => {
    expect(pushRecent(['a', 'b'], 'b')).toEqual(['b', 'a']);
    expect(pushRecent(['a', 'b', 'c'], 'd', 3)).toEqual(['d', 'a', 'b']);
  });
});

describe('room code input', () => {
  it('shows dashes, accepts pasted dashes and strips them for the API', () => {
    expect(codeInputText('rerwsnvq5b')).toBe('RER-WSNV-Q5B');
    expect(codeInputText('RER-WSNV-Q5B')).toBe('RER-WSNV-Q5B');
    expect(codeInputText('rer')).toBe('RER');
    expect(codeForApi('rer-wsnv-q5b')).toBe('RERWSNVQ5B');
  });
  it('never exceeds one code', () => {
    expect(codeForApi(codeInputText('A'.repeat(30)))).toHaveLength(ROOM_CODE_LENGTH);
  });
});

describe('filterConversations', () => {
  const make = (name: string, text: string): AnyConversation =>
    ({
      kind: 'direct',
      id: name,
      peer: { id: name, displayName: name },
      lastMessage: { text },
    }) as AnyConversation;
  const list = [make('Asha', 'see you at lunch'), make('Ben', 'Lunch?'), make('Chen', 'ok')];
  it('matches names and message previews', () => {
    expect(filterConversations(list, 'ash').map((c) => c.id)).toEqual(['Asha']);
    expect(filterConversations(list, 'LUNCH').map((c) => c.id)).toEqual(['Asha', 'Ben']);
  });
  it('returns everything for an empty query', () => {
    expect(filterConversations(list, '  ')).toHaveLength(3);
  });
});
