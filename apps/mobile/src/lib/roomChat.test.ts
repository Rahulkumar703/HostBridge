import { describe, expect, it } from 'vitest';
import {
  chatNotice,
  describeSaveFailure,
  isRetryable,
  NOTICE_GUEST,
  NOTICE_SIGNED_IN,
  saveTarget,
  sendWithRetry,
} from './roomChat';

describe('save target (inCallChatTarget)', () => {
  it('guests are live only, signed-in users are saved', () => {
    expect(saveTarget(false)).toBe('live-only');
    expect(saveTarget(true)).toBe('room-chat');
    expect(chatNotice(false)).toBe(NOTICE_GUEST);
    expect(chatNotice(true)).toBe(NOTICE_SIGNED_IN);
  });
});

describe('save failures', () => {
  it('says plainly why a message was not saved', () => {
    expect(describeSaveFailure(403)).toContain('closed');
    expect(describeSaveFailure(429)).toContain('Too many');
    expect(describeSaveFailure(500)).toContain('could not be saved');
  });
  it('retries only network and server errors', () => {
    expect([0, 500, 503].every(isRetryable)).toBe(true);
    expect([400, 403, 429].some(isRetryable)).toBe(false);
  });
});

describe('sendWithRetry', () => {
  const fast = { sleep: () => Promise.resolve() };
  it('retries a network error and then succeeds', async () => {
    let calls = 0;
    await sendWithRetry(async () => {
      calls += 1;
      if (calls < 3) throw Object.assign(new Error('x'), { status: 0 });
    }, fast);
    expect(calls).toBe(3);
  });
  it('gives up after the delays and rethrows', async () => {
    let calls = 0;
    await expect(
      sendWithRetry(async () => {
        calls += 1;
        throw Object.assign(new Error('x'), { status: 503 });
      }, fast),
    ).rejects.toMatchObject({ status: 503 });
    expect(calls).toBe(3);
  });
  it('does not retry a closed chat or a rate limit', async () => {
    for (const status of [403, 429]) {
      let calls = 0;
      await expect(
        sendWithRetry(async () => {
          calls += 1;
          throw Object.assign(new Error('x'), { status });
        }, fast),
      ).rejects.toBeTruthy();
      expect(calls).toBe(1);
    }
  });
});
