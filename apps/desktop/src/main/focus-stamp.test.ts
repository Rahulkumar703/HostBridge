import { describe, expect, it } from 'vitest';
import { createFocusStamp } from './focus-stamp';

function setup(pid: number, files: Map<string, string>, clock: { t: number }) {
  return createFocusStamp({
    pid,
    file: 'stamp.json',
    now: () => clock.t,
    fs: {
      writeFileSync: (path, data) => void files.set(path, data),
      readFileSync: (path) => {
        const v = files.get(path);
        if (v === undefined) throw new Error('ENOENT');
        return v;
      },
      renameSync: (from, to) => {
        files.set(to, files.get(from) as string);
        files.delete(from);
      },
    },
  });
}

describe('focus stamp', () => {
  it('sees a recent focus of another process', () => {
    const files = new Map<string, string>();
    const clock = { t: 10_000 };
    const a = setup(1, files, clock);
    const b = setup(2, files, clock);
    b.markFocus();
    clock.t += 200;
    expect(a.otherFocusedSince(10_000 - 500)).toBe(true);
  });

  it('ignores its own stamp', () => {
    const files = new Map<string, string>();
    const clock = { t: 10_000 };
    const a = setup(1, files, clock);
    a.markFocus();
    expect(a.otherFocusedSince(0)).toBe(false);
  });

  it('ignores a stale stamp', () => {
    const files = new Map<string, string>();
    const clock = { t: 10_000 };
    setup(2, files, clock).markFocus();
    clock.t += 60_000;
    expect(setup(1, files, clock).otherFocusedSince(clock.t - 500)).toBe(false);
  });

  it('gives false for a missing, corrupt or odd file', () => {
    const clock = { t: 10_000 };
    const files = new Map<string, string>();
    const a = setup(1, files, clock);
    expect(a.otherFocusedSince(0)).toBe(false);
    for (const bad of [
      'not json',
      'null',
      '[]',
      '{"pid":"2","at":10000}',
      '{"pid":2,"at":"x"}',
      '{"pid":-2,"at":10000}',
      '{"pid":2,"at":99999999999}',
      '{"pid":2,"at":null}',
      `{"pid":2,"at":10000,"x":"${'y'.repeat(400)}"}`,
    ]) {
      files.set('stamp.json', bad);
      expect(a.otherFocusedSince(0), bad.slice(0, 30)).toBe(false);
    }
  });

  it('never throws when it cannot write', () => {
    const stamp = createFocusStamp({
      pid: 1,
      fs: {
        writeFileSync: () => {
          throw new Error('EACCES');
        },
        readFileSync: () => '',
        renameSync: () => undefined,
      },
    });
    expect(() => stamp.markFocus()).not.toThrow();
  });
});
