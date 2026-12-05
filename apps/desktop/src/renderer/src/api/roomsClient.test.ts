import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRoomsApi } from './roomsClient';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const api = createRoomsApi(async () => 'http://127.0.0.1:8787');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('listMyRooms', () => {
  it('gets /rooms with the access token in the header and returns the parsed rooms', async () => {
    const rooms = [
      {
        code: 'ABCDEFGHJK',
        expiresAt: '2030-01-01T00:00:00.000Z',
        createdAt: '2029-12-31T00:00:00.000Z',
      },
    ];
    const fetchFn = vi.fn(async () => json(rooms));
    vi.stubGlobal('fetch', fetchFn);
    await expect(api.listMyRooms('access-jwt')).resolves.toEqual(rooms);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8787/rooms');
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>)['authorization']).toBe('Bearer access-jwt');
  });

  it('rejects an answer that does not match the schema', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json([{ code: 'bad' }])),
    );
    await expect(api.listMyRooms('t')).rejects.toThrow();
  });

  it('reports a refusal as an ApiError with its status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ error: { code: 'unauthorized' } }, 401)),
    );
    await expect(api.listMyRooms('t')).rejects.toMatchObject({ status: 401 });
  });
});

describe('room switches', () => {
  it('posts the lock and chat switches with a JSON body and the token', async () => {
    const fetchFn = vi.fn(async () => json({}));
    vi.stubGlobal('fetch', fetchFn);
    await api.setRoomLocked('ABCDEFGHJK', true, 'jwt');
    await api.setChatClosed('ABCDEFGHJK', false, 'jwt');
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit][];
    expect(calls[0]?.[0]).toBe('http://127.0.0.1:8787/rooms/ABCDEFGHJK/lock');
    expect(calls[0]?.[1].body).toBe(JSON.stringify({ locked: true }));
    expect(calls[1]?.[0]).toBe('http://127.0.0.1:8787/rooms/ABCDEFGHJK/chat');
    expect(calls[1]?.[1].body).toBe(JSON.stringify({ closed: false }));
    expect((calls[0]?.[1].headers as Record<string, string>)['authorization']).toBe('Bearer jwt');
  });

  it('reads locked and chatClosed from the participants answer, Off when absent', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ participants: [], locked: true, chatClosed: true })),
    );
    await expect(api.getRoomState('ABCDEFGHJK', 't')).resolves.toEqual({
      locked: true,
      chatClosed: true,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({ participants: [] })),
    );
    await expect(api.getRoomState('ABCDEFGHJK', 't')).resolves.toEqual({
      locked: false,
      chatClosed: false,
    });
  });
});
