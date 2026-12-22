import {
  callCardState,
  callCardSubtitle,
  callTitle,
  type CallCardState,
  type DmMessage,
} from '@hostbridge/shared';

export interface CallCardView {
  state: CallCardState;
  /** Row 1: 'Voice call', 'In call', 'Missed call'... */
  title: string;
  /** Row 2: time, plus the duration once the call ended. */
  subtitle: string;
  /** Epoch ms the call was answered; set only while the call is ongoing (live timer). */
  ongoingSince: number | null;
}

/** What a call card shows (ADR-0028); `timeText` is the clock text of the message. */
export function callCardView(m: DmMessage, timeText: string, nowMs: number): CallCardView {
  const state = callCardState(m, nowMs);
  const title = state === 'ongoing' ? 'In call' : callTitle(m.callMedia, state);
  const answered = m.call?.answeredAt ? Date.parse(m.call.answeredAt) : NaN;
  return {
    state,
    title,
    subtitle: callCardSubtitle(timeText, state, m.call?.durationSeconds),
    ongoingSince: state === 'ongoing' && Number.isFinite(answered) ? answered : null,
  };
}

/** Whole seconds since `sinceMs`, never negative. */
export function elapsedSeconds(sinceMs: number, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - sinceMs) / 1000));
}
