import {
  CALL_RING_SECONDS,
  buildRows,
  callCardState,
  callCardSubtitle,
  callTitle,
  type ChatRow,
  type DmCallMedia,
  type LocalMessage,
} from '@hostbridge/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useWindowShown } from '../../hooks/useWindowShown';
import { emojiOnlyLook } from '../emojiOnly';
import { CameraIcon, PhoneIcon } from '../Icons';
import { Avatar } from './Avatar';
import { SubtitleCardView } from './SubtitleCardView';

/** Messages from the same person within this time share one header. */
const GROUP_MS = 5 * 60 * 1000;

const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/** '0:32', '12:05', '1:03:09'. */
export function formatElapsed(totalSeconds: number): string {
  const total = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** Live "In call" timer. It ticks only while the window is shown, and only one card has one. */
function ElapsedTimer({ since }: { since: string }) {
  const shown = useWindowShown();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!shown) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [shown]);
  return <span>{formatElapsed((now - Date.parse(since)) / 1000)}</span>;
}

/** The current time, updated only when a ringing invitation is about to turn into "missed". */
function useRingClock(messages: readonly LocalMessage[]): number {
  const [now, setNow] = useState(() => Date.now());
  const nextEnd = useMemo(() => {
    let end = Infinity;
    for (const m of messages) {
      if (m.kind !== 'call_invite' || m.call?.answeredAt) continue;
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
  /** Room chats: the name of a sender; direct chats use peerName. */
  nameOf?(senderId: string): string;
  hasOlder: boolean;
  /** Calls cannot start now (connecting). */
  callsDisabled: boolean;
  onLoadOlder(): void;
  onRetry(clientId: string): void;
  onJoin(roomCode: string, media: DmCallMedia): void;
  /** Calls the other person again (from a missed call card). */
  onCallBack(media: DmCallMedia): void;
}

export function MessageList(props: Props) {
  const { messages, myId, peerName, hasOlder, callsDisabled } = props;
  const nameOf = props.nameOf ?? (() => peerName);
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

  const msgAt = (i: number): LocalMessage | null => {
    const r = rows[i];
    return r && r.type !== 'date' ? r.message : null;
  };
  const sameGroup = (a: LocalMessage | null, b: LocalMessage | null) =>
    a !== null &&
    b !== null &&
    a.senderId === b.senderId &&
    Date.parse(b.createdAt) - Date.parse(a.createdAt) < GROUP_MS;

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
      {rows.map((row: ChatRow, i) => {
        if (row.type === 'date') {
          return (
            <div key={row.key} role="separator" className="flex justify-center py-3">
              <span className="row-glass rounded-full px-3 py-0.5 text-xs font-medium text-muted">
                {row.label}
              </span>
            </div>
          );
        }
        const m = row.message;
        const mine = m.senderId === myId;
        const grouped = sameGroup(msgAt(i - 1), m);
        const last = !sameGroup(m, msgAt(i + 1));
        const who = nameOf(m.senderId);
        const tail = last ? (mine ? 'rounded-br-sm' : 'rounded-bl-sm') : '';
        const look = emojiOnlyLook(m.text);
        return (
          <div
            key={row.key}
            data-side={mine ? 'mine' : 'theirs'}
            className={`flex items-end gap-2 ${mine ? 'justify-end' : 'justify-start'} ${grouped ? 'mt-0.5' : 'mt-3'}`}
          >
            {!mine && (
              <div className="w-8 shrink-0">
                {last && (
                  <span
                    role="img"
                    aria-label={who}
                    title={who}
                    className="group/avatar relative block"
                  >
                    <Avatar name={who} size="sm" />
                    <span
                      aria-hidden
                      className="glass-popover pointer-events-none absolute bottom-full left-0 z-10 mb-1 hidden rounded-field px-2 py-1 text-xs whitespace-nowrap group-hover/avatar:block"
                    >
                      {who}
                    </span>
                  </span>
                )}
              </div>
            )}
            <div
              className={`flex min-w-0 flex-col ${m.kind === 'subtitle' ? 'w-full max-w-md' : 'max-w-[70%]'} ${mine ? 'items-end' : 'items-start'}`}
            >
              {m.kind === 'call_invite' ? (
                <InviteCard
                  message={m}
                  mine={mine}
                  tail={tail}
                  now={now}
                  disabled={callsDisabled}
                  onJoin={props.onJoin}
                  onCallBack={props.onCallBack}
                />
              ) : m.kind === 'subtitle' && m.subtitle ? (
                <SubtitleCardView card={m.subtitle} time={clock(m.createdAt)} mine={mine} />
              ) : (
                <div
                  data-emoji-only={look.count > 0 ? look.count : undefined}
                  className={`flex min-w-16 max-w-full flex-wrap items-end justify-end gap-x-2 rounded-card px-3 py-1.5 ${tail} ${
                    look.count > 0 ? '' : mine ? 'gold-glass text-accent-ink' : 'row-glass'
                  }`}
                >
                  <p
                    data-testid="message-text"
                    className={`min-w-0 break-words whitespace-pre-wrap ${look.sizeClass || 'text-[0.95rem]'}`}
                  >
                    {m.text}
                  </p>
                  <time
                    dateTime={m.createdAt}
                    className={`ml-auto text-[0.7rem] ${mine && look.count === 0 ? 'text-accent-ink/70' : 'text-muted'}`}
                  >
                    {clock(m.createdAt)}
                  </time>
                </div>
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
  tail,
  now,
  disabled,
  onJoin,
  onCallBack,
}: {
  message: LocalMessage;
  mine: boolean;
  tail: string;
  now: number;
  disabled: boolean;
  onJoin(roomCode: string, media: DmCallMedia): void;
  onCallBack(media: DmCallMedia): void;
}) {
  const media: DmCallMedia = message.callMedia ?? 'voice';
  const video = media === 'video';
  const roomCode = message.roomCode;
  let state = callCardState(message, now);
  if (state === 'ringing' && roomCode === null) state = 'missed';
  const live = state === 'ringing' || state === 'ongoing';
  const title = callTitle(media, state);
  const time = clock(message.createdAt);
  const answeredAt = message.call?.answeredAt ?? null;
  const subtitle = callCardSubtitle(time, state, message.call?.durationSeconds);
  const muted = mine ? 'text-accent-ink/70' : 'text-muted';
  const surface = `flex w-full max-w-xs items-center gap-3 rounded-card px-3 py-2 text-left ${tail} ${
    mine ? 'gold-glass text-accent-ink' : 'row-glass'
  }`;
  const body = (
    <>
      <span
        data-testid={video ? 'call-icon-video' : 'call-icon-voice'}
        className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${
          state === 'missed' ? 'bg-danger/20 text-danger' : 'bg-accent/20 text-accent'
        }`}
      >
        {video ? <CameraIcon /> : <PhoneIcon />}
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-sm font-semibold ${state === 'missed' ? 'text-danger' : ''}`}>
          {title}
        </span>
        <span className={`block text-xs ${muted}`}>
          {state === 'ongoing' && answeredAt ? (
            <>
              In call · <ElapsedTimer since={answeredAt} />
            </>
          ) : state === 'ongoing' ? (
            'In call'
          ) : (
            subtitle
          )}
        </span>
      </span>
    </>
  );
  if (state === 'missed') {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={() => onCallBack(media)}
        aria-label={`Call back, ${title.toLowerCase()}, ${time}`}
        className={`${surface} cursor-pointer hover:brightness-110 focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-default disabled:opacity-60`}
      >
        {body}
      </button>
    );
  }
  return (
    <div role="group" aria-label={`${title}, ${subtitle}`} className={surface}>
      {body}
      {live && (state === 'ongoing' || !mine) && roomCode && (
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
