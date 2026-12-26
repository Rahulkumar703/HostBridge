import { describe, expect, it } from 'vitest';
import {
  CHAT_MAX_BYTES,
  CHAT_MAX_TEXT,
  chatMessageSchema,
  cleanChatText,
  decodeChatMessage,
  encodeChatMessage,
  encodeMeetingMetadata,
  mergeMeetingMetadata,
  parseMeetingMetadata,
} from './chat';

declare const TextEncoder: new () => { encode(input: string): Uint8Array };

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

describe('chat message', () => {
  it('round-trips a message', () => {
    const encoded = encodeChatMessage('  hello  ');
    expect(encoded).not.toBeNull();
    expect(decodeChatMessage(encoded as Uint8Array)).toBe('hello');
  });

  it('keeps line breaks, tabs and indentation, and fits the longest text in a packet', () => {
    const text = '- one\r\n    - two\n\n```\n\tx\n```';
    expect(decodeChatMessage(encodeChatMessage(text) as Uint8Array)).toBe(
      '- one\n    - two\n\n```\n\tx\n```',
    );
    const hindi = '\u0915'.repeat(CHAT_MAX_TEXT);
    expect(decodeChatMessage(encodeChatMessage(hindi) as Uint8Array)).toBe(hindi);
  });

  it('refuses empty, blank and too long text', () => {
    expect(encodeChatMessage('   ')).toBeNull();
    expect(encodeChatMessage('a'.repeat(CHAT_MAX_TEXT + 1))).toBeNull();
    expect(encodeChatMessage('a'.repeat(CHAT_MAX_TEXT))).not.toBeNull();
  });

  it('strips control and bidi characters', () => {
    const codes = [0x0, 0x7, 0x7f, 0x85, 0x61c, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202e];
    codes.push(0x2066, 0x2069, 0xfeff);
    const hostile = codes.map((c) => String.fromCodePoint(c)).join('');
    expect(cleanChatText(`a${hostile}b\n`)).toBe('ab');
    expect(cleanChatText('café \u{1f600}')).toBe('café \u{1f600}');
    expect(decodeChatMessage(bytes({ v: 1, text: hostile }))).toBeNull();
  });

  it('drops extra fields (no name), wrong version and wrong types', () => {
    expect(decodeChatMessage(bytes({ v: 1, text: 'x', name: 'Boss' }))).toBeNull();
    expect(decodeChatMessage(bytes({ v: 2, text: 'x' }))).toBeNull();
    expect(decodeChatMessage(bytes({ v: 1, text: 5 }))).toBeNull();
    expect(decodeChatMessage(bytes(['x']))).toBeNull();
    expect(chatMessageSchema.safeParse(null).success).toBe(false);
  });

  it('drops oversized packets before decoding and invalid bytes', () => {
    expect(decodeChatMessage(new Uint8Array(CHAT_MAX_BYTES + 1))).toBeNull();
    expect(decodeChatMessage(new Uint8Array([0xff, 0xfe]))).toBeNull();
    expect(decodeChatMessage(new TextEncoder().encode('not json'))).toBeNull();
  });
});

describe('meeting metadata', () => {
  it('round-trips and cleans the name', () => {
    const json = encodeMeetingMetadata(`  Ann${String.fromCodePoint(0x202e)} `, 1_700_000_000_000);
    expect(parseMeetingMetadata(json)).toEqual({ startedBy: 'Ann', startedAt: 1_700_000_000_000 });
  });
  it('strips zero-width and format characters', () => {
    const codes = [0xad, 0x180e, 0x200b, 0x200c, 0x200d, 0x2060, 0x2062, 0x2064, 0xfeff];
    const hostile = codes.map((c) => String.fromCodePoint(c)).join('');
    expect(cleanChatText(`a${hostile}b`)).toBe('ab');
    expect(decodeChatMessage(bytes({ v: 1, text: hostile }))).toBeNull();
  });

  it('keeps a name of emoji valid: it is cut by UTF-16 length, so the merge never fails', () => {
    const emoji = String.fromCodePoint(0x1f600);
    const merged = mergeMeetingMetadata('', { startedBy: `x${emoji.repeat(60)}`, startedAt: 5 });
    const name = parseMeetingMetadata(merged)?.startedBy ?? '';
    expect(name.length).toBeLessThanOrEqual(64);
    expect(name.endsWith(emoji)).toBe(true); // no half character at the cut
    expect(name.startsWith('x')).toBe(true);
  });

  it('cuts a long name and refuses an empty one or a bad time', () => {
    const long = parseMeetingMetadata(encodeMeetingMetadata('x'.repeat(200), 5));
    expect(long?.startedBy).toHaveLength(64);
    expect(encodeMeetingMetadata('   ', 5)).toBeNull();
    expect(encodeMeetingMetadata('Ann', -1)).toBeNull();
  });
  it('rejects spoofed, malformed and oversized metadata', () => {
    expect(parseMeetingMetadata('')).toBeNull();
    expect(parseMeetingMetadata(undefined)).toBeNull();
    expect(parseMeetingMetadata('not json')).toBeNull();
    expect(parseMeetingMetadata('{"startedBy":"A","startedAt":1,"x":1}')).toBeNull();
    expect(parseMeetingMetadata('{"startedBy":"A","startedAt":"1"}')).toBeNull();
    expect(parseMeetingMetadata('{"startedBy":"","startedAt":1}')).toBeNull();
    expect(parseMeetingMetadata(`{"startedBy":"${'a'.repeat(65)}","startedAt":1}`)).toBeNull();
    expect(
      parseMeetingMetadata(JSON.stringify({ startedBy: 'A', startedAt: 1, pad: 'x'.repeat(2000) })),
    ).toBeNull();
  });

  const OWNER = 'user:11111111-1111-1111-1111-111111111111';

  it('accepts chatClosed and the owner, and keeps the schema strict', () => {
    const json = mergeMeetingMetadata('', { chatClosed: true, ownerIdentity: OWNER });
    expect(parseMeetingMetadata(json)).toEqual({ chatClosed: true, ownerIdentity: OWNER });
    expect(parseMeetingMetadata('{"chatClosed":"yes"}')).toBeNull();
    expect(parseMeetingMetadata('{"ownerIdentity":"user:x"}')).toBeNull();
    expect(parseMeetingMetadata('{"startedBy":"A"}')).toBeNull(); // name and time go together
  });

  it('merges without clobbering: start and chat state survive each other', () => {
    const started = mergeMeetingMetadata('', {
      startedBy: 'Ann',
      startedAt: 5,
      ownerIdentity: OWNER,
    });
    const closed = mergeMeetingMetadata(started, { chatClosed: true });
    expect(parseMeetingMetadata(closed)).toEqual({
      startedBy: 'Ann',
      startedAt: 5,
      ownerIdentity: OWNER,
      chatClosed: true,
    });
    const reopened = mergeMeetingMetadata(closed, { chatClosed: false });
    expect(parseMeetingMetadata(reopened)).toEqual({
      startedBy: 'Ann',
      startedAt: 5,
      ownerIdentity: OWNER,
    });
  });

  it('replaces unusable existing text and refuses an unusable result', () => {
    expect(parseMeetingMetadata(mergeMeetingMetadata('garbage', { chatClosed: true }))).toEqual({
      chatClosed: true,
    });
    expect(mergeMeetingMetadata('', { startedBy: '   ', startedAt: 5 })).toBeNull();
  });
});

describe('chat packet v2', () => {
  const cid = '123e4567-e89b-42d3-a456-426614174000';
  it('round-trips v2 and reads v1', async () => {
    const { encodeChatMessageV2, decodeChatPacket, encodeChatMessage } = await import('./chat');
    const v2 = encodeChatMessageV2(' hi ', cid);
    expect(v2 && decodeChatPacket(v2)).toEqual({ text: 'hi', cid });
    const v1 = encodeChatMessage('yo');
    expect(v1 && decodeChatPacket(v1)).toEqual({ text: 'yo', cid: null });
    expect(encodeChatMessageV2('', cid)).toBeNull();
    expect(decodeChatPacket(new Uint8Array([1, 2]))).toBeNull();
  });
});
