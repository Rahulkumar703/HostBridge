import { useEffect, useState } from 'react';
import { formatRoomCode } from '@hostbridge/shared';
import { HistoryDisclosure } from './HistoryDisclosure';
import { getDirectCallCodes } from './historyCleanup';

/**
 * Saved subtitles of calls made from a direct chat whose room is not in "My rooms" (the other person
 * made it). Only rooms that really have saved lines on this PC are listed.
 */
export function DirectCallHistory({ exclude }: { exclude: readonly string[] }) {
  const [codes, setCodes] = useState<string[]>([]);
  const skip = exclude.join(',');
  useEffect(() => {
    const api = window.hostbridge?.history;
    if (!api) return;
    let current = true;
    const wanted = getDirectCallCodes().filter((code) => !skip.split(',').includes(code));
    void Promise.all(
      wanted.map((code) =>
        api
          .summary(code)
          .then((s) => (s.count > 0 ? code : null))
          .catch(() => null),
      ),
    ).then((found) => {
      if (current) setCodes(found.filter((code): code is string => code !== null));
    });
    return () => {
      current = false;
    };
  }, [skip]);

  if (codes.length === 0) return null;
  return (
    <section aria-label="Saved subtitles from calls" className="grid gap-2">
      <h3 className="text-sm text-muted">Saved subtitles from calls</h3>
      <ul className="grid gap-2">
        {codes.map((code) => (
          <li key={code} className="grid gap-2 row-glass rounded-card p-3">
            <p className="font-mono tracking-widest text-accent">{formatRoomCode(code)}</p>
            <HistoryDisclosure code={code} />
          </li>
        ))}
      </ul>
    </section>
  );
}
