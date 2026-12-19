import { describe, expect, it } from 'vitest';
import { ApiError } from './apiClient';
import { describeStartError, describeStartFailure } from './startErrors';

describe('describeStartFailure', () => {
  it('explains the open rooms limit with a Manage rooms action', () => {
    const result = describeStartFailure(403, 'forbidden');
    expect(result.message).toContain('limit of 3 open rooms');
    expect(result.action).toBe('manage_rooms');
  });

  it('explains the daily limit without an action', () => {
    const result = describeStartFailure(403, 'too_many_today');
    expect(result.message).toBe('You have created too many rooms today. Try again tomorrow.');
    expect(result.action).toBeUndefined();
  });

  it('explains a locked room, not the room limit', () => {
    expect(describeStartFailure(403, 'room_locked').message).toContain('locked by its owner');
    expect(describeStartFailure(403, 'room_locked').action).toBeUndefined();
  });

  it('explains rate limits', () => {
    expect(describeStartFailure(429, null).message).toContain('wait a minute'.replace('w', 'W'));
  });

  it('mentions the connection only when the service was not reached', () => {
    expect(describeStartFailure(0, null).message).toContain('Check your connection');
    expect(describeStartFailure(500, null).message).not.toContain('connection');
  });

  it('reads an ApiError and treats anything else as unreachable', () => {
    expect(describeStartError(new ApiError(403, 'too_many_open')).action).toBe('manage_rooms');
    expect(describeStartError(new Error('x')).message).toContain('Check your connection');
  });
});
