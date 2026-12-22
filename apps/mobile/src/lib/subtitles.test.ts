import { encodeSubtitlePacket, type DmMessage, type SubtitleCard } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import { mergeCallChat, storedToItem } from './chat';
import {
  formatAtMs,
  SubtitleInbox,
  subtitleCopyText,
  subtitleHeader,
  subtitlePreviewText,
} from './subtitles';

const card: SubtitleCard = {
  startedAt: '2026-12-19T10:00:00.000Z',
  lines: [
    { speaker: 'Asha', source: 'microphone', text: 'Hello', atMs: 0 },
    { speaker: 'Ben', source: 'screen', text: 'Hi there', atMs: 65_000 },
  ],
};
const CID = '11111111-1111-4111-8111-111111111111';
const bytes = () => encodeSubtitlePacket(card, CID) as Uint8Array;
const who = { identity: 'user:a', name: 'Asha' };

describe('subtitle formatting', () => {
  it('formats offsets as m:ss and h:mm:ss', () => {
    expect(formatAtMs(0)).toBe('0:00');
    expect(formatAtMs(65_000)).toBe('1:05');
    expect(formatAtMs(3_725_000)).toBe('1:02:05');
  });

  it('builds header, copy text and preview', () => {
    expect(subtitleHeader(card, '10:00')).toBe('Subtitles · 2 lines · 10:00');
    expect(subtitleCopyText(card)).toBe('[0:00] Asha: Hello\n[1:05] Ben: Hi there');
    expect(subtitlePreviewText(null, card)).toBe('Subtitles (2 lines)');
    expect(subtitlePreviewText('Subtitles (2 lines)', null)).toBe('Subtitles (2 lines)');
  });
});

describe('subtitle inbox', () => {
  it('accepts a valid packet from another sender', () => {
    const item = new SubtitleInbox().accept(bytes(), who, 'user:me', null, 1000);
    expect(item).toMatchObject({ kind: 'subtitle', clientId: CID, name: 'Asha', mine: false });
  });

  it('ignores own echoes, unknown senders and bad packets', () => {
    const inbox = new SubtitleInbox();
    expect(inbox.accept(bytes(), who, 'user:a', null, 1)).toBeNull();
    expect(inbox.accept(bytes(), undefined, 'user:me', null, 1)).toBeNull();
    expect(inbox.accept(new Uint8Array(20_000), who, 'user:me', null, 1)).toBeNull();
    expect(inbox.accept(new TextEncoder().encode('{}'), who, 'user:me', null, 1)).toBeNull();
  });

  it('drops non-owners while the chat is closed', () => {
    const meta = { chatClosed: true, ownerIdentity: 'user:owner' };
    const inbox = new SubtitleInbox();
    expect(inbox.accept(bytes(), who, 'user:me', meta, 1)).toBeNull();
    const owner = { identity: 'user:owner', name: 'Olu' };
    expect(inbox.accept(bytes(), owner, 'user:me', meta, 1)).not.toBeNull();
  });

  it('allows 5 cards per 5 seconds per sender', () => {
    const inbox = new SubtitleInbox();
    const got = Array.from({ length: 7 }, (_, i) =>
      inbox.accept(bytes(), who, 'user:me', null, 1000 + i),
    );
    expect(got.filter(Boolean)).toHaveLength(5);
    expect(inbox.accept(bytes(), who, 'user:me', null, 7000)).not.toBeNull();
  });
});

describe('live and stored subtitle copies', () => {
  it('shows one copy when live and stored share a client id', () => {
    const live = new SubtitleInbox().accept(bytes(), who, 'user:me', null, 1000);
    const stored = storedToItem(
      {
        id: '5',
        kind: 'subtitle',
        senderId: 'u1',
        text: 'Subtitles (2 lines)',
        createdAt: '2026-12-19T10:00:01.000Z',
        clientId: CID,
        subtitle: card,
      } as unknown as DmMessage,
      'me',
      () => 'Asha',
    );
    expect(stored.kind).toBe('subtitle');
    const merged = mergeCallChat([live!], [stored]);
    expect(merged).toHaveLength(1);
    expect(merged[0]?.id).toBe('stored-5');
  });
});
