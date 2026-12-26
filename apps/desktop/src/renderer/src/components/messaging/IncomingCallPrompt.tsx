import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRegisterOverlay } from '../../hooks/useOverlayOpen';
import type { IncomingCall } from '../../messaging/incomingCall';
import { CameraIcon, PhoneIcon } from '../Icons';
import { Avatar } from './Avatar';

interface Props {
  call: IncomingCall;
  /** Already in a call (or joining one): shown as "busy", Accept is not offered. */
  inCall: boolean;
  /** Busy only: this person hosts the current room, so the caller can be added to it. */
  isHost?: boolean;
  /** `media` is how the person answers: a video call can be answered as voice only. */
  onAccept: (call: IncomingCall, media: IncomingCall['media']) => void;
  onDecline: (call: IncomingCall) => void;
  /** Busy host only: send the caller the invitation to the current room. */
  onAddToCall?: (call: IncomingCall) => void;
}

const kindText = (call: IncomingCall) => (call.media === 'video' ? 'video call' : 'voice call');

/**
 * The caller screen for a call from a chat: a full-window overlay with the caller's avatar and name.
 * It is drawn into document.body above every screen and dialog (Settings included), so it shows
 * wherever the person is in the app. The caller's live video is not shown behind it: the call has no
 * way to look at a room without joining it, and joining would publish.
 * While in a call it shows the caller as busy: no Accept; the room host may add the caller to the call.
 */
export function IncomingCallPrompt({
  call,
  inCall,
  isHost = false,
  onAccept,
  onDecline,
  onAddToCall,
}: Props) {
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [added, setAdded] = useState(false);
  useRegisterOverlay();
  useEffect(() => {
    primaryRef.current?.focus();
  }, [inCall, isHost, call.messageId]);

  const video = call.media === 'video';
  const canAdd = inCall && isHost && onAddToCall !== undefined;
  const title = inCall
    ? `${call.callerName} is calling while you are in a call`
    : `Incoming ${kindText(call)} from ${call.callerName}`;
  return createPortal(
    <div
      role="alertdialog"
      aria-modal="true"
      aria-label={title}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onDecline(call);
      }}
      className="glass-strong fixed inset-x-0 top-9 bottom-0 z-[55] grid place-items-center overflow-y-auto p-4"
    >
      <div className="grid justify-items-center gap-3 text-center short:gap-1">
        <p className="eyebrow">
          {inCall ? `Busy: ${kindText(call)}` : `Incoming ${kindText(call)}`}
        </p>
        <Avatar name={call.callerName} size="lg" />
        <h2 className="text-3xl font-semibold tracking-tight break-words short:text-xl">
          {call.callerName}
        </h2>
        <p role="status" className="pill-glass text-muted">
          <span aria-hidden className="dot" /> {inCall ? 'You are in a call' : 'Ringing…'}
        </p>
        <div className="mt-4 flex flex-wrap justify-center gap-3 short:mt-1">
          <button
            type="button"
            ref={inCall && !canAdd ? primaryRef : undefined}
            className="btn btn-danger"
            aria-label={`Decline call from ${call.callerName}`}
            onClick={() => onDecline(call)}
          >
            Decline
          </button>
          {inCall ? (
            canAdd && (
              <button
                type="button"
                ref={primaryRef}
                className="btn btn-primary"
                disabled={added}
                onClick={() => {
                  if (added) return;
                  setAdded(true);
                  onAddToCall(call);
                }}
              >
                Add to this call
              </button>
            )
          ) : (
            <>
              {video && (
                <button
                  type="button"
                  className="btn btn-secondary-glass"
                  onClick={() => onAccept(call, 'voice')}
                >
                  <span aria-hidden className="[&_svg]:size-4">
                    <PhoneIcon />
                  </span>
                  Accept as voice
                </button>
              )}
              <button
                type="button"
                ref={primaryRef}
                className="btn btn-primary"
                onClick={() => onAccept(call, call.media)}
              >
                <span aria-hidden className="[&_svg]:size-4">
                  {video ? <CameraIcon /> : <PhoneIcon />}
                </span>
                {video ? 'Accept as video' : 'Accept'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
