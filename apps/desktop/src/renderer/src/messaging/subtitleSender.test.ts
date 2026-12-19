import { describe, expect, it, vi } from 'vitest';
import type { SubtitleCard } from '@hostbridge/shared';
import { ApiError } from '../api/apiClient';
import { createSubtitleSender } from './subtitleSender';
import { fakeApi } from './fixtures';

const card: SubtitleCard = {
  lines: [{ speaker: 'Ann', source: 'microphone', text: 'hello', atMs: 0 }],
  startedAt: '2026-12-01T10:00:00.000Z',
};

function setup(over: Partial<Parameters<typeof createSubtitleSender>[0]> = {}) {
  const api = fakeApi();
  const publish = vi.fn<(c: SubtitleCard, id: string) => Promise<boolean>>(async () => true);
  const adopt = vi.fn();
  const sender = createSubtitleSender({
    api,
    getAccessToken: async () => 'tok',
    publisherFor: () => publish,
    adopt,
    wait: async () => undefined,
    ...over,
  });
  return { api, publish, adopt, sender };
}

describe('subtitle sender', () => {
  it('publishes the live packet and posts the stored copy with the same client id', async () => {
    const { api, publish, adopt, sender } = setup();
    const result = await sender.send('ABCDE-FGHJK', card);
    expect(result).toEqual({ ok: true, live: true });
    const cid = publish.mock.calls[0]?.[1];
    expect(api.sendRoomSubtitles).toHaveBeenCalledWith('tok', 'ABCDE-FGHJK', cid, card);
    expect(adopt).toHaveBeenCalledTimes(1);
  });

  it('only stores when not connected to that room', async () => {
    const { api, sender } = setup({ publisherFor: () => null });
    expect(sender.isLive('ABCDE-FGHJK')).toBe(false);
    expect(await sender.send('ABCDE-FGHJK', card)).toEqual({ ok: true, live: false });
    expect(api.sendRoomSubtitles).toHaveBeenCalledTimes(1);
  });

  it('retries network errors with the same client id', async () => {
    const { api, sender } = setup();
    api.sendRoomSubtitles
      .mockRejectedValueOnce(new ApiError(0, null))
      .mockRejectedValueOnce(new ApiError(503, null));
    const result = await sender.send('ABCDE-FGHJK', card);
    expect(result.ok).toBe(true);
    const ids = api.sendRoomSubtitles.mock.calls.map((c: unknown[]) => c[2]);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(1);
  });

  it.each([
    [401, /sign-in ended/],
    [403, /owner closed the chat/],
    [409, /could not be sent as they are/],
    [429, /too fast/],
  ])('shows a friendly message for %i without retrying', async (status, text) => {
    const { api, sender } = setup();
    api.sendRoomSubtitles.mockRejectedValue(new ApiError(status, null));
    const result = await sender.send('ABCDE-FGHJK', card);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(text);
    expect(api.sendRoomSubtitles).toHaveBeenCalledTimes(1);
  });

  it('says others saw it live when saving fails', async () => {
    const { api, sender } = setup();
    api.sendRoomSubtitles.mockRejectedValue(new ApiError(403, null));
    const result = await sender.send('ABCDE-FGHJK', card);
    expect(!result.ok && result.message).toMatch(/saw it/);
  });
});
