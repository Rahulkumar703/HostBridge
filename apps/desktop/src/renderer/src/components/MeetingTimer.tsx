import { useEffect, useState, useSyncExternalStore } from 'react';
import { formatElapsed } from '../realtime/meetingTime';
import type { ChatSource } from './chatSource';

/** Time since the meeting began. Re-renders only itself; ticks once a second while visible. */
export function MeetingTimer({ chat }: { chat: ChatSource }) {
  const startedAt = useSyncExternalStore(chat.subscribe, () => chat.getSnapshot().meetingStartedAt);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (startedAt === null) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const sync = () => {
      stop();
      if (document.hidden) return; // no wake-ups while the window is hidden
      setNow(Date.now());
      timer = setInterval(() => setNow(Date.now()), 1000);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', sync);
    };
  }, [startedAt]);

  if (startedAt === null) return null;
  return (
    <span
      role="timer"
      aria-label="Time in the call"
      className="pill-glass shrink-0 whitespace-nowrap px-3 py-1 font-mono text-xs text-muted tabular-nums"
    >
      {formatElapsed(Math.max(0, now - startedAt))}
    </span>
  );
}
