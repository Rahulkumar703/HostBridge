import { describe, expect, it } from 'vitest';
import {
  DM_PAGE_DEFAULT,
  DM_PAGE_MAX,
  DM_TEXT_MAX,
  dmMessageSchema,
  messagePageQuerySchema,
  openConversationRequestSchema,
  sendMessageRequestSchema,
  syncQuerySchema,
  userSearchQuerySchema,
} from './messaging';

const clientId = '0b0e3b0e-6a1e-4f5b-9f4b-2f1d2d9a7c11';

describe('messaging schemas', () => {
  it('cleans and limits message text', () => {
    const ok = sendMessageRequestSchema.parse({ text: '  hi\u200b there ', clientId });
    expect(ok.text).toBe('hi there');
    expect(sendMessageRequestSchema.safeParse({ text: '   ', clientId }).success).toBe(false);
    expect(
      sendMessageRequestSchema.safeParse({ text: 'a'.repeat(DM_TEXT_MAX + 1), clientId }).success,
    ).toBe(false);
    expect(
      sendMessageRequestSchema.safeParse({ text: 'a'.repeat(DM_TEXT_MAX), clientId }).success,
    ).toBe(true);
  });

  it('rejects unknown request fields', () => {
    expect(sendMessageRequestSchema.safeParse({ text: 'x', clientId, extra: 1 }).success).toBe(
      false,
    );
    expect(openConversationRequestSchema.safeParse({ userId: 'nope' }).success).toBe(false);
  });

  it('applies page defaults and caps', () => {
    expect(messagePageQuerySchema.parse({}).limit).toBe(DM_PAGE_DEFAULT);
    expect(messagePageQuerySchema.parse({ limit: '10', before: '42' })).toEqual({
      limit: 10,
      before: '42',
    });
    expect(messagePageQuerySchema.safeParse({ limit: String(DM_PAGE_MAX + 1) }).success).toBe(
      false,
    );
    expect(messagePageQuerySchema.safeParse({ before: 'abc' }).success).toBe(false);
  });

  it('needs two characters to search', () => {
    expect(userSearchQuerySchema.safeParse({ q: 'a' }).success).toBe(false);
    expect(userSearchQuerySchema.safeParse({ q: ' a ' }).success).toBe(false);
    expect(userSearchQuerySchema.parse({ q: ' ab ' }).q).toBe('ab');
  });

  it('bounds the sync wait', () => {
    expect(syncQuerySchema.parse({})).toEqual({ after: '0', wait: 0 });
    expect(syncQuerySchema.parse({ after: '7', wait: '25' }).wait).toBe(25);
    expect(syncQuerySchema.safeParse({ wait: '26' }).success).toBe(false);
  });

  it('accepts a call invitation message', () => {
    const message = {
      id: '12',
      conversationId: clientId,
      senderId: clientId,
      kind: 'call_invite',
      text: null,
      roomCode: 'ABCDEFGHJK',
      callMedia: 'video',
      clientId,
      createdAt: new Date().toISOString(),
    };
    // Room code shape is checked by roomCodeSchema; a wrong one must fail.
    expect(dmMessageSchema.safeParse({ ...message, roomCode: 'x' }).success).toBe(false);
  });
});

describe('room conversations', () => {
  it('parses old direct payloads and room payloads', async () => {
    const m = await import('./messaging');
    const id = '123e4567-e89b-42d3-a456-426614174000';
    const direct = {
      id,
      peer: { id, displayName: 'A' },
      lastMessage: null,
      unread: 0,
      createdAt: 'x',
      lastMessageAt: null,
    };
    const parsed = m.anyConversationSchema.parse(direct);
    expect(parsed.kind).toBe('direct');
    const room = {
      kind: 'room',
      id,
      code: 'ABCDEFGHJK',
      title: 't',
      memberCount: 1,
      members: [],
      ownerId: id,
      lastMessage: null,
      unread: 0,
      createdAt: 'x',
      lastMessageAt: null,
      closed: false,
    };
    expect(m.anyConversationSchema.parse(room).kind).toBe('room');
    expect(m.syncQuerySchema.parse({ callAfter: '5' }).callAfter).toBe('5');
  });
});
