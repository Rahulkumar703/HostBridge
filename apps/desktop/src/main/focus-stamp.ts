import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** A focus stamp older than this before our blur began does not count as "the user clicked there". */
export const STAMP_BEFORE_BLUR_MS = 500;
const MAX_STAMP_BYTES = 256;
const FILE_NAME = 'hostbridge-focus-stamp.json';

interface StampFs {
  writeFileSync(path: string, data: string): void;
  readFileSync(path: string): string;
  renameSync(from: string, to: string): void;
}

export interface FocusStamp {
  /** Call on this window's 'focus': records that this process was focused just now. Never throws. */
  markFocus(): void;
  /**
   * True when ANOTHER process stamped a focus at or after `sinceMs` (and not in the future). The file is
   * untrusted: any bad shape or value gives false, whose worst effect is the normal reassert.
   */
  otherFocusedSince(sinceMs: number): boolean;
}

/**
 * Tiny cross-process "who was focused last" note, so two HostBridge instances do not keep raising each
 * other: the one that lost focus to the other skips its blur reassert (no polling, no native code).
 */
export function createFocusStamp(
  deps: {
    pid?: number;
    file?: string;
    now?: () => number;
    fs?: StampFs;
  } = {},
): FocusStamp {
  const pid = deps.pid ?? process.pid;
  const file = deps.file ?? join(tmpdir(), FILE_NAME);
  const now = deps.now ?? Date.now;
  const fs: StampFs = deps.fs ?? {
    writeFileSync: (path, data) => writeFileSync(path, data, { encoding: 'utf8' }),
    readFileSync: (path) => readFileSync(path, { encoding: 'utf8' }),
    renameSync,
  };
  return {
    markFocus() {
      try {
        const temp = `${file}.${pid}.tmp`;
        fs.writeFileSync(temp, JSON.stringify({ pid, at: now() }));
        fs.renameSync(temp, file);
      } catch {
        // A missing stamp only means one normal reassert.
      }
    },
    otherFocusedSince(sinceMs) {
      try {
        const text = fs.readFileSync(file);
        if (typeof text !== 'string' || text.length > MAX_STAMP_BYTES) return false;
        const data: unknown = JSON.parse(text);
        if (typeof data !== 'object' || data === null) return false;
        const { pid: otherPid, at } = data as { pid?: unknown; at?: unknown };
        if (typeof otherPid !== 'number' || !Number.isInteger(otherPid) || otherPid <= 0)
          return false;
        if (typeof at !== 'number' || !Number.isFinite(at)) return false;
        if (otherPid === pid) return false;
        return at >= sinceMs && at <= now() + 1000;
      } catch {
        return false;
      }
    },
  };
}
