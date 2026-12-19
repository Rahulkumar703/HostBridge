import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { DmStoreApi, DmState } from '../messaging/dmStore';
import { pickIncomingCall, type IncomingCall } from '../messaging/incomingCall';
import type { AlertPrefs } from '../messaging/alertPrefs';

const NONE = () => () => undefined;
const EMPTY: Pick<DmState, 'conversations' | 'messages'> = { conversations: [], messages: {} };

/**
 * A native notice for a call. Only the caller's name is shown (never message text) and there is no
 * sound (ADR-0029). Only works when the notification permission is granted, which main allows only
 * while the Settings switch is on.
 */
function notifyCall(call: IncomingCall): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  try {
    const n = new Notification(`${call.callerName} is calling`, {
      tag: call.messageId,
      silent: true,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // no notice; the dialog still shows when the window is shown
  }
}

/**
 * The call that rings now (or null), plus how to dismiss it. Everything here is opt-in (ADR-0029):
 * with "Incoming call popup" off there is no call, no timer and no notification; the notification
 * needs its own switch and is raised once per call while the window is hidden.
 */
export function useIncomingCall(opts: {
  dm: DmStoreApi | null;
  myId: string | null;
  windowShown: boolean;
  alerts: AlertPrefs;
}): { call: IncomingCall | null; dismiss: (messageId: string) => void } {
  const { dm, windowShown, alerts } = opts;
  const myId = alerts.popup ? opts.myId : null;
  const notificationsOn = alerts.popup && alerts.notifications;
  const state = useSyncExternalStore(dm ? dm.subscribe : NONE, dm ? dm.getState : () => EMPTY);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const [, setTick] = useState(0);
  const call = myId
    ? pickIncomingCall({
        conversations: state.conversations,
        messages: state.messages,
        myId,
        nowMs: Date.now(),
        dismissed,
      })
    : null;
  const endsAt = call?.endsAt ?? null;
  const callId = call?.messageId ?? null;
  const callRef = useRef(call);
  callRef.current = call;

  // The ring ends by itself: look again right after.
  useEffect(() => {
    if (endsAt === null) return;
    const timer = setTimeout(() => setTick((n) => n + 1), Math.max(endsAt - Date.now(), 0) + 50);
    return () => clearTimeout(timer);
  }, [endsAt]);

  // Hidden window: one notification per call.
  const notified = useRef(new Set<string>());
  useEffect(() => {
    const current = callRef.current;
    if (!notificationsOn || !current || windowShown || notified.current.has(current.messageId)) {
      return;
    }
    notified.current.add(current.messageId);
    notifyCall(current);
  }, [callId, windowShown, notificationsOn]);

  const dismiss = useCallback((messageId: string) => {
    setDismissed((prev) => new Set(prev).add(messageId));
  }, []);
  return { call, dismiss };
}
