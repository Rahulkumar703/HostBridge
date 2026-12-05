/** Elapsed meeting time as 'm:ss', or 'h:mm:ss' from one hour on. Negative counts as zero. */
export function formatElapsed(ms: number): string {
  const total = Math.floor(Math.max(0, Number.isFinite(ms) ? ms : 0) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, '0');
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`
    : `${minutes}:${seconds}`;
}

const IST_CLOCK = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** Wall-clock time in India Standard Time as 'h:mm AM' or 'h:mm PM' (no seconds). */
export function formatClockIST(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  const parts = IST_CLOCK.formatToParts(new Date(ms));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  const hour = get('hour').replace(/^0(?=\d)/, '');
  return `${hour}:${get('minute')} ${get('dayPeriod').replace(/\./g, '').toUpperCase()}`;
}
