import { SUBTITLE_MAX_STREAMS } from '@hostbridge/shared';

interface Entry<T> {
  stream: T;
  /** True between sentences: this slot may be given to another source. */
  atEndpoint: boolean;
}

/**
 * Keeps at most `max` recognizer streams, one per source. A source that arrives when the pool is
 * full is refused, unless a stream is between sentences: then that stream is replaced, so streams
 * switch only at an endpoint (ADR-0016).
 */
export class StreamPool<T> {
  private readonly entries = new Map<string, Entry<T>>();

  constructor(
    private readonly create: () => T,
    private readonly dispose: (stream: T) => void,
    private readonly max: number = SUBTITLE_MAX_STREAMS,
    private readonly onRelease: (sourceId: string) => void = () => undefined,
  ) {}

  get size(): number {
    return this.entries.size;
  }

  has(sourceId: string): boolean {
    return this.entries.has(sourceId);
  }

  /** The stream for this source, or null if the cap is reached and none can be replaced. */
  acquire(sourceId: string): T | null {
    const existing = this.entries.get(sourceId);
    if (existing) return existing.stream;
    if (this.entries.size >= this.max) {
      const free = [...this.entries.entries()].find(([, e]) => e.atEndpoint);
      if (!free) return null;
      this.release(free[0]);
    }
    const entry = { stream: this.create(), atEndpoint: false };
    this.entries.set(sourceId, entry);
    return entry.stream;
  }

  markEndpoint(sourceId: string, atEndpoint: boolean): void {
    const entry = this.entries.get(sourceId);
    if (entry) entry.atEndpoint = atEndpoint;
  }

  release(sourceId: string): void {
    const entry = this.entries.get(sourceId);
    if (!entry) return;
    this.entries.delete(sourceId);
    this.dispose(entry.stream);
    this.onRelease(sourceId);
  }

  clear(): void {
    for (const id of [...this.entries.keys()]) this.release(id);
  }
}
