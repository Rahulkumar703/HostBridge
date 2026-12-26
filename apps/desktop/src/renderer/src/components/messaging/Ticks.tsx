import { compareIds, type LocalMessage, type Receipt } from '@hostbridge/shared';

export type TickState = 'sent' | 'delivered' | 'read';

/** Where your message is; null when it has no ticks (not sent yet, deleted, a call, not known). */
export function tickState(message: LocalMessage, receipt: Receipt | null): TickState | null {
  if (!receipt || message.status !== undefined || message.deleted) return null;
  if (message.kind === 'call_invite') return null;
  if (compareIds(message.id, receipt.readId) <= 0) return 'read';
  return compareIds(message.id, receipt.deliveredId) <= 0 ? 'delivered' : 'sent';
}

const WORDS: Record<TickState, string> = { sent: 'Sent', delivered: 'Delivered', read: 'Read' };

/**
 * One tick: sent. Two: it reached their app. Two golden ones on a dark chip: read. The chip makes
 * "read" a different shape too, and keeps gold visible on the gold bubble.
 */
export function Ticks({ state }: { state: TickState }) {
  return (
    <span
      role="img"
      aria-label={WORDS[state]}
      title={WORDS[state]}
      data-ticks={state}
      className={`inline-flex shrink-0 self-center ${state === 'read' ? 'tick-read' : ''}`}
    >
      <svg
        aria-hidden
        viewBox={state === 'sent' ? '0 0 16 12' : '0 0 21 12'}
        className="h-3 w-auto"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M2 6.5 5.5 10 13 2.2" />
        {state !== 'sent' && <path d="m10.2 9.8.3.2L18 2.2" />}
      </svg>
    </span>
  );
}
