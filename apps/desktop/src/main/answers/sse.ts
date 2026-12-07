/** Minimal server-sent events parser (WHATWG event-stream format). No dependency. */

export interface SseEvent {
  event?: string;
  data: string;
}

/**
 * Yields one event per blank-line-terminated block. Handles chunks split anywhere (inside a
 * multi-byte character, inside a line, between CR and LF) and LF, CRLF or CR line ends.
 */
export async function* parseSse(
  stream: ReadableStream<Uint8Array>,
): AsyncGenerator<SseEvent, void, undefined> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let event: string | undefined;
  let data: string[] = [];

  const dispatch = (): SseEvent | null => {
    const out = data.length > 0 ? { ...(event ? { event } : {}), data: data.join('\n') } : null;
    event = undefined;
    data = [];
    return out;
  };

  const handleLine = (line: string): SseEvent | null => {
    if (line === '') return dispatch();
    if (line.startsWith(':')) return null;
    const colon = line.indexOf(':');
    const field = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? '' : line.slice(colon + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'data') data.push(value);
    else if (field === 'event') event = value;
    return null;
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      for (;;) {
        const match = /\r\n|\n|\r/.exec(buffer);
        if (!match) break;
        // A CR at the very end may be the first half of CRLF: wait for the next chunk.
        if (match[0] === '\r' && match.index === buffer.length - 1 && !done) break;
        const line = buffer.slice(0, match.index);
        buffer = buffer.slice(match.index + match[0].length);
        const out = handleLine(line);
        if (out) yield out;
      }
      if (done) break;
    }
    if (buffer) {
      const out = handleLine(buffer);
      if (out) yield out;
    }
    const last = dispatch();
    if (last) yield last;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
