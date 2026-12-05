import { describe, expect, it } from 'vitest';
import { describeError } from './errorMessages';

describe('describeError', () => {
  it('tells a locked room apart from a removal', () => {
    expect(describeError({ kind: 'room_locked' })).toBe(
      'This room is locked by the owner. Ask them to unlock it, then try again.',
    );
    expect(describeError({ kind: 'removed' })).toBe('The room owner removed you from this room.');
  });
});
