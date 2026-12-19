import { describe, expect, it } from 'vitest';
import {
  DAILY_LIMIT_MESSAGE,
  LOCKED_MESSAGE,
  NETWORK_MESSAGE,
  RATE_LIMIT_MESSAGE,
  ROOM_LIMIT_MESSAGE,
  startFailure,
} from './startFailure';

const FALLBACK = 'Could not start the call.';

describe('startFailure', () => {
  it('maps the open-room limit (today 403 forbidden) to a message with Manage rooms', () => {
    expect(
      startFailure(
        { status: 403, code: 'forbidden', detail: 'Room limit reached. End a room and try again.' },
        FALLBACK,
      ),
    ).toEqual({ message: ROOM_LIMIT_MESSAGE, action: 'manage_rooms' });
  });

  it('maps the explicit too_many_open code the same way', () => {
    expect(startFailure({ status: 403, code: 'too_many_open' }, FALLBACK)).toEqual({
      message: ROOM_LIMIT_MESSAGE,
      action: 'manage_rooms',
    });
  });

  it('maps the daily limit without an action', () => {
    expect(startFailure({ status: 403, code: 'too_many_today' }, FALLBACK)).toEqual({
      message: DAILY_LIMIT_MESSAGE,
    });
    expect(
      startFailure(
        { status: 403, code: 'forbidden', detail: 'Too many rooms created today.' },
        FALLBACK,
      ),
    ).toEqual({ message: DAILY_LIMIT_MESSAGE });
  });

  it('maps 429 and a locked room', () => {
    expect(startFailure({ status: 429, code: 'rate_limited' }, FALLBACK).message).toBe(
      RATE_LIMIT_MESSAGE,
    );
    expect(startFailure({ status: 403, code: 'room_locked' }, FALLBACK).message).toBe(
      LOCKED_MESSAGE,
    );
  });

  it('keeps the connection hint for real network failures only', () => {
    expect(startFailure({ status: 0, code: 'network' }, FALLBACK).message).toBe(NETWORK_MESSAGE);
    expect(startFailure({ status: 500, code: 'server_error' }, FALLBACK).message).toBe(FALLBACK);
  });

  it('leaves other forbidden answers (for example removed from the room) to the fallback', () => {
    expect(
      startFailure(
        { status: 403, code: 'forbidden', detail: 'You were removed from this room.' },
        FALLBACK,
      ),
    ).toEqual({ message: FALLBACK });
  });
});
