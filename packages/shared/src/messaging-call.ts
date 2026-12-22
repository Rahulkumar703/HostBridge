import { CALL_RING_SECONDS, type DmMessage } from './messaging';

export type CallCardState = 'ringing' | 'ongoing' | 'ended' | 'missed';

/** Which state a call card shows. `nowMs` is epoch milliseconds. */
export function callCardState(
  msg: Pick<DmMessage, 'createdAt' | 'call'>,
  nowMs: number,
): CallCardState {
  const call = msg.call;
  if (call?.answeredAt) return call.endedAt ? 'ended' : 'ongoing';
  const age = (nowMs - Date.parse(msg.createdAt)) / 1000;
  return age < CALL_RING_SECONDS ? 'ringing' : 'missed';
}

/** '45 s', '12 min 5 s', '1 h 3 min', '0 s'. */
export function formatCallDuration(seconds: number): string {
  const total = Math.floor(seconds);
  if (!Number.isFinite(total) || total < 1) return '0 s';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;
  return `${s} s`;
}

/** Row 2 of a call card: '4:32 PM · 12 min 5 s' once ended, else just the time. */
export function callCardSubtitle(
  timeText: string,
  state: CallCardState,
  durationSeconds: number | null | undefined,
): string {
  if (state === 'ended' && durationSeconds !== null && durationSeconds !== undefined) {
    return `${timeText} \u00b7 ${formatCallDuration(durationSeconds)}`;
  }
  return timeText;
}
