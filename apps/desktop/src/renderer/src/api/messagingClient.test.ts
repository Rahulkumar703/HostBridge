import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMessagingApi } from './messagingClient';
import { CONV, conv } from '../messaging/fixtures';

afterEach(() => vi.unstubAllGlobals());

function stubFetch(body: unknown) {
  const fetchFn = vi.fn(async () => new Response(JSON.stringify(body), { status: 200 }));
  vi.stubGlobal('fetch', fetchFn);
  return fetchFn;
}
const api = createMessagingApi(async () => 'http://api.test');

describe('messaging client', () => {
  it('sends the token only in the header and encodes the search text', async () => {
    const fetchFn = stubFetch({ users: [] });
    await api.searchUsers('tok', 'a b&c');
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://api.test/m/users?q=a%20b%26c');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });

  it('accepts both answer shapes when opening a conversation', async () => {
    stubFetch(conv());
    expect((await api.openConversation('t', 'u')).id).toBe(CONV);
    stubFetch({ conversations: [conv()] });
    expect((await api.openConversation('t', 'u')).id).toBe(CONV);
  });

  it('asks for sync after a cursor without waiting', async () => {
    const fetchFn = stubFetch({ messages: [], conversations: [], cursor: '7', hasMore: false });
    await api.sync('t', '7');
    expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe(
      'http://api.test/m/sync?after=7&wait=0',
    );
  });

  it('rejects an answer that does not match the shared schema', async () => {
    stubFetch({ conversations: 'nope' });
    await expect(api.conversations('t')).rejects.toThrow();
  });
});
