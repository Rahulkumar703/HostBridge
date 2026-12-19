import type { HistoryEntry } from '@hostbridge/shared';

const two = (n: number): string => String(n).padStart(2, '0');

/** Local `YYYY-MM-DD HH:MM`. */
export function dateTime(t: number): string {
  const d = new Date(t);
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** `YYYYMMDD-HHMM` for file names. */
export function fileStamp(t: number): string {
  return dateTime(t).replace(/-/g, '').replace(' ', '-').replace(':', '');
}

/** Plain text of a room's history for the clipboard or a .txt file: "Name (mic): text", oldest first. */
export function formatHistory(entries: readonly HistoryEntry[]): string {
  const out: string[] = [];
  for (const e of entries) {
    if (e.kind === 'line') {
      out.push(`${e.who} (${e.src === 'share' ? 'screen' : 'mic'}): ${e.text}`);
    } else {
      if (e.q) out.push(`Question: ${e.q}`);
      out.push(`Answer: ${e.text}`);
    }
  }
  return out.join('\n') + '\n';
}
