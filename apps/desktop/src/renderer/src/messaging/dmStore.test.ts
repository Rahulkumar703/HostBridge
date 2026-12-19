import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/apiClient';
import { DmStore, POLL_IN_CALL_MS } from './dmStore';
import { CONV, ME, conv, fakeApi, msg, type FakeMessagingApi } from './fixtures';

let api: FakeMessagingApi;
let signOut: ReturnType<typeof vi.fn<() => void>>;
let refresh: ReturnType<typeof vi.fn<() => Promise<string | null>>>;
let store: DmStore;

beforeEach(() => {
  vi.useFakeTimers();
  api = fakeApi();
  signOut = vi.fn<() => void>();
  refresh = vi.fn<() => Promise<string | null>>(async () => 'fresh-token');
  store = new DmStore({
    api,
    getAccessToken: async () => 'token',
    refreshAccessToken: refresh,
    signOut,
  });
});
afterEach(() => {
  store.stop();
  vi.useRealTimers();
});

const flush = () => vi.advanceTimersByTimeAsync(0);
async function started() {
  store.start(ME);
  await flush();
}

describe('DmStore', () => {
  it('loads the conversation list and my profile at start', async () => {
    await started();
    expect(store.getState().conversations).toHaveLength(1);
    expect(store.getState().loaded).toBe(true);
    expect(store.getState().discoverable).toBe(true);
  });

  it('polls every 10 s while shown, with no 3 s ringing poll, by default (alerts off)', async () => {
    await started();
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(api.sync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('polls every 3 s while shown once the popup switch is on, and back to 10 s when off again', async () => {
    await started();
    store.setAlerts({ ring: true, hidden: false });
    await flush();
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(api.sync.mock.calls.length).toBeGreaterThanOrEqual(3);
    store.setAlerts({ ring: false, hidden: false });
    await flush();
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(api.sync).not.toHaveBeenCalled();
  });

  it('asks only for news after the highest message it has', async () => {
    await started();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(api.sync).toHaveBeenLastCalledWith('token', '5', '0');
  });

  it('makes no request at all while hidden by default, and catches up when shown', async () => {
    await started();
    store.setVisible(false);
    await flush();
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(api.sync).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    store.setVisible(true);
    await flush();
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('polls only every 15 s while hidden when "check while hidden" is on, and stops when off', async () => {
    await started();
    store.setAlerts({ ring: true, hidden: true });
    store.setVisible(false);
    await flush();
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(14_000);
    expect(api.sync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.sync).toHaveBeenCalledTimes(1);
    store.setAlerts({ ring: true, hidden: false }); // takes effect at once, no restart
    await flush();
    expect(vi.getTimerCount()).toBe(0);
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.sync).not.toHaveBeenCalled();
  });

  it('polls slowly while in a call', async () => {
    await started();
    store.setInCall(true);
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(POLL_IN_CALL_MS - 1000);
    expect(api.sync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('stops and forgets everything on stop (signed out)', async () => {
    await started();
    store.stop();
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(api.sync).not.toHaveBeenCalled();
    expect(store.getState().conversations).toEqual([]);
  });

  it('backs off after an error', async () => {
    await started();
    store.setAlerts({ ring: true, hidden: false });
    await flush();
    api.sync.mockRejectedValue(new ApiError(0, null));
    await vi.advanceTimersByTimeAsync(3_000);
    expect(store.getState().error).toBe('unreachable');
    api.sync.mockClear();
    await vi.advanceTimersByTimeAsync(5_000); // the next try is 6 s later
    expect(api.sync).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('shows a sent message at once, then confirms it', async () => {
    await started();
    store.send(conv(), 'hi there');
    expect(store.getState().messages[CONV]?.[0]).toMatchObject({
      text: 'hi there',
      status: 'sending',
    });
    await flush();
    const list = store.getState().messages[CONV] ?? [];
    expect(list[0]).toMatchObject({ id: '9', text: 'hi there' });
    expect(list[0]?.status).toBeUndefined();
    expect(list).toHaveLength(1);
  });

  it('marks a failed send and retries it with the same clientId', async () => {
    await started();
    api.send.mockRejectedValueOnce(new ApiError(0, null));
    store.send(conv(), 'hi');
    await flush();
    const failed = store.getState().messages[CONV]?.[0];
    expect(failed?.status).toBe('failed');
    store.retry(conv(), failed?.clientId ?? '');
    await flush();
    expect(api.send).toHaveBeenCalledTimes(2);
    expect(api.send.mock.calls[1]?.[3]).toBe(failed?.clientId);
    expect(store.getState().messages[CONV]?.[0]?.status).toBeUndefined();
  });

  it('refreshes the token once on 401 and retries the call', async () => {
    api.conversations.mockRejectedValueOnce(new ApiError(401, null));
    await started();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(api.conversations).toHaveBeenLastCalledWith('fresh-token');
    expect(store.getState().conversations).toHaveLength(1);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('signs out when the refreshed token is refused too', async () => {
    api.conversations.mockRejectedValue(new ApiError(401, null));
    await started();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('signs out when no new token can be had', async () => {
    refresh.mockResolvedValue(null);
    api.conversations.mockRejectedValue(new ApiError(401, null));
    await started();
    expect(signOut).toHaveBeenCalledTimes(1);
  });

  it('merges news from sync into conversations and messages (unread)', async () => {
    await started();
    api.sync.mockResolvedValueOnce({
      messages: [msg('6')],
      conversations: [conv({ unread: 2 })],
      cursor: '6',
      hasMore: false,
    });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(store.getState().messages[CONV]?.[0]?.id).toBe('6');
    expect(store.getState().conversations[0]?.unread).toBe(2);
  });

  it('starts a call and returns the room code, keeping the invitation message', async () => {
    await started();
    const code = await store.startCall(CONV, 'voice');
    expect(code).toBe('ABCDEFGHJK');
    expect(store.getState().messages[CONV]?.[0]?.kind).toBe('call_invite');
  });

  it('marks read: clears the unread count and tells the server', async () => {
    api.conversations.mockResolvedValue([conv({ unread: 3 })]);
    await started();
    store.markRead(CONV, '5');
    expect(store.getState().conversations[0]?.unread).toBe(0);
    await flush();
    expect(api.markRead).toHaveBeenCalledWith('token', CONV, '5');
  });

  it('saves the discovery choice', async () => {
    await started();
    await store.setDiscoverable(false);
    expect(api.setDiscoverable).toHaveBeenCalledWith('token', false);
    expect(store.getState().discoverable).toBe(false);
  });
});
