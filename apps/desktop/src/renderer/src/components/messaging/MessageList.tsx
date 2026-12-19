import {
  CALL_RING_SECONDS,
  buildRows,
  callInviteState,
  type ChatRow,
  type DmCallMedia,
  type LocalMessage,
} from '@hostbridge/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CameraIcon, PhoneIcon } from '../Icons';
import { Avatar } from './Avatar';

/** Messages from the same person within this time share one header. */
const GROUP_MS = 5 * 60 * 1000;

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** The current time, updated only when a ringing invitation is about to turn into "missed". */
function useRingClock(messages: readonly LocalMessage[]): number {
  const [now, setNow] = useState(() => Date.now());
  const nextEnd = useMemo(() => {
    let end = Infinity;
    for (const m of messages) {
      if (m.kind !== 'call_invite') continue;
      const at = Date.parse(m.createdAt) + CALL_RING_SECONDS * 1000;
      if (at > now && at < end) end = at;
    }
    return end;
  }, [messages, now]);
  useEffect(() => {
    if (nextEnd === Infinity) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(nextEnd - Date.now(), 0) + 50);
    return () => clearTimeout(timer);
  }, [nextEnd]);
  return now;
}

interface Props {
  /** Newest first, as the store keeps them. */
  messages: readonly LocalMessage[];
  myId: string;
  myName: string;
  peerName: string;
  hasOlder: boolean;
  /** Calls cannot start now (connecting). */
  callsDisabled: boolean;
  onLoadOlder(): void;
  onRetry(clientId: string): void;
  onJoin(roomCode: string, media: DmCallMedia): void;
}

export function MessageList(props: Props) {
  const { messages, myId, myName, peerName, hasOlder, callsDisabled } = props;
  const now = useRingClock(messages);
  const rows = useMemo(() => [...buildRows(messages, new Date())].reverse(), [messages]);
  const scroller = useRef<HTMLDivElement>(null);
  const newest = messages[0]?.id;

  // Stay at the bottom when new messages arrive, unless the reader scrolled up to look at old ones.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const mine = messages[0]?.senderId === myId;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (mine || nearBottom || el.scrollTop === 0) el.scrollTop = el.scrollHeight;
  }, [newest, messages, myId]);

  let previous: LocalMessage | null = null;
  return (
    <div
      ref={scroller}
      role="log"
      aria-label={`Conversation with ${peerName}`}
      aria-live="polite"
      className="min-h-0 flex-1 overflow-y-auto px-3 py-2 [scrollbar-width:thin]"
    >
      {hasOlder && (
        <div className="grid justify-center pb-2">
          <button
            type="button"
            onClick={props.onLoadOlder}
            className="btn-secondary-glass btn-sm focus-visible:outline-2 focus-visible:outline-accent"
          >
            Load older messages
          </button>
        </div>
      )}
      {rows.length === 0 && (
        <p className="py-8 text-center text-sm text-muted">
          This is the start of your conversation with {peerName}. Say hello.
        </p>
      )}
      {rows.map((row: ChatRow) => {
        if (row.type === 'date') {
          previous = null;
          return (
            <div key={row.key} role="separator" className="flex items-center gap-3 py-3">
              <span className="h-px flex-1 bg-line" />
              <span className="text-xs font-medium text-muted">{row.label}</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          );
        }
        const m = row.message;
        const grouped =
          previous !== null &&
          previous.senderId === m.senderId &&
          Date.parse(m.createdAt) - Date.parse(previous.createdAt) < GROUP_MS;
        previous = m;
        const sender = m.senderId === myId ? myName : peerName;
        return (
          <div
            key={row.key}
            className={`group flex gap-3 rounded-field px-2 py-0.5 hover:bg-fg/5 ${grouped ? '' : 'mt-3'}`}
          >
            <div className="w-10 shrink-0">{!grouped && <Avatar name={sender} />}</div>
            <div className="min-w-0 flex-1">
              {!grouped && (
                <p className="flex items-baseline gap-2">
                  <span className="font-semibold">{sender}</span>
                  <time dateTime={m.createdAt} className="text-xs text-muted">
                    {clock(m.createdAt)}
                  </time>
                </p>
              )}
              {m.kind === 'call_invite' ? (
                <InviteCard
                  message={m}
                  mine={m.senderId === myId}
                  now={now}
                  disabled={callsDisabled}
                  onJoin={props.onJoin}
                />
              ) : (
                <p className="text-[0.95rem] break-words whitespace-pre-wrap">{m.text}</p>
              )}
              {m.status === 'sending' && <p className="text-xs text-muted">Sending…</p>}
              {m.status === 'failed' && (
                <p className="flex items-center gap-2 text-xs text-danger">
                  Not sent.
                  <button
                    type="button"
                    onClick={() => props.onRetry(m.clientId)}
                    className="btn-secondary-glass btn-sm focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    Retry
                  </button>
                </p>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function InviteCard({
  message,
  mine,
  now,
  disabled,
  onJoin,
}: {
  message: LocalMessage;
  mine: boolean;
  now: number;
  disabled: boolean;
  onJoin(roomCode: string, media: DmCallMedia): void;
}) {
  const media: DmCallMedia = message.callMedia ?? 'voice';
  const video = media === 'video';
  const ringing = callInviteState(message, now) === 'ringing' && message.roomCode !== null;
  const title = ringing
    ? video
      ? 'Video call'
      : 'Voice call'
    : video
      ? 'Missed video call'
      : 'Missed call';
  const time = clock(message.createdAt);
  const roomCode = message.roomCode;
  return (
    <div
      role="group"
      aria-label={`${title}, ${time}`}
      className="row-glass mt-1 flex max-w-xs items-center gap-3 rounded-field px-3 py-2"
    >
      <span
        data-testid={video ? 'call-icon-video' : 'call-icon-voice'}
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${
          ringing ? 'bg-accent/20 text-accent' : 'bg-danger/20 text-danger'
        }`}
      >
        {video ? <CameraIcon /> : <PhoneIcon />}
      </span>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-semibold ${ringing ? '' : 'text-danger'}`}>{title}</p>
        <p className="text-xs text-muted">{time}</p>
      </div>
      {ringing && !mine && roomCode && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onJoin(roomCode, media)}
          aria-label={`Join ${video ? 'video' : 'voice'} call`}
          className="btn btn-primary btn-sm focus-visible:outline-2 focus-visible:outline-accent"
        >
          <PhoneIcon />
        </button>
      )}
    </div>
  );
}
