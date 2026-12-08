import type { HistoryEntry } from '@hostbridge/shared';

const two = (n: number): string => String(n).padStart(2, '0');

function stamp(t: number): string {
  const d = new Date(t);
  return `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}

/** Local `YYYY-MM-DD HH:MM`. */
export function dateTime(t: number): string {
  const d = new Date(t);
  return `${String(d.getFullYear())}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** `YYYYMMDD-HHMM` for file names. */
export function fileStamp(t: number): string {
  return dateTime(t).replace(/-/g, '').replace(' ', '-').replace(':', '');
}

/** Plain text of a room's history for the clipboard or a .txt file. Oldest first. */
export function formatHistory(
  code: string,
  entries: readonly HistoryEntry[],
  startedAt?: number,
): string {
  const out: string[] = [`HostBridge room ${code}`];
  if (startedAt !== undefined) out.push(`Meeting started ${dateTime(startedAt)}`);
  out.push('');
  for (const e of entries) {
    if (e.kind === 'line') {
      out.push(`[${stamp(e.t)}] ${e.who}${e.src === 'share' ? ' (shared screen)' : ''}: ${e.text}`);
    } else {
      if (e.q) out.push(`[${stamp(e.t)}] Question: ${e.q}`);
      out.push(`[${stamp(e.t)}] Answer${e.model ? ` (${e.model})` : ''}: ${e.text}`);
    }
  }
  return out.join('\n') + '\n';
}
