import { describe, expect, it } from 'vitest';
import { parseSse, type SseEvent } from './sse';

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      for (const c of chunks) controller.enqueue(c);
      controller.close();
    },
  });
}
const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

async function collect(chunks: Uint8Array[]): Promise<SseEvent[]> {
  const out: SseEvent[] = [];
  for await (const e of parseSse(streamOf(chunks))) out.push(e);
  return out;
}

describe('parseSse', () => {
  it('parses LF events', async () => {
    expect(await collect([enc('data: one\n\ndata: two\n\n')])).toEqual([
      { data: 'one' },
      { data: 'two' },
    ]);
  });

  it('parses CRLF events and event names', async () => {
    expect(await collect([enc('event: message\r\ndata: {"a":1}\r\n\r\n')])).toEqual([
      { event: 'message', data: '{"a":1}' },
    ]);
  });

  it('joins several data lines and ignores comments', async () => {
    expect(await collect([enc(': keep-alive\ndata: a\ndata: b\n\n')])).toEqual([{ data: 'a\nb' }]);
  });

  it('handles chunks split mid-line and between CR and LF', async () => {
    const text = 'data: hel';
    const events = await collect([enc(text), enc('lo\r'), enc('\n\r'), enc('\ndata: x\r\n\r\n')]);
    expect(events).toEqual([{ data: 'hello' }, { data: 'x' }]);
  });

  it('handles a multi-byte character split across chunks', async () => {
    const bytes = enc('data: क्या\n\n');
    const events = await collect([bytes.slice(0, 8), bytes.slice(8)]);
    expect(events).toEqual([{ data: 'क्या' }]);
  });

  it('delivers a final event that has no blank line after it', async () => {
    expect(await collect([enc('data: last')])).toEqual([{ data: 'last' }]);
  });

  it('skips blocks without data', async () => {
    expect(await collect([enc('event: ping\n\ndata: ok\n\n')])).toEqual([{ data: 'ok' }]);
  });
});
