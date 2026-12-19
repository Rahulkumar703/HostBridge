import type { IncomingCall } from '../../messaging/incomingCall';
import { Dialog } from '../ui/Dialog';
import { CameraIcon, PhoneIcon } from '../Icons';
import { Avatar } from './Avatar';

interface Props {
  call: IncomingCall;
  /** Already in a call: only a small banner, and Accept is off. */
  inCall: boolean;
  onAccept: (call: IncomingCall) => void;
  onDecline: (call: IncomingCall) => void;
}

const kindText = (call: IncomingCall) => (call.media === 'video' ? 'video call' : 'voice call');

/** The ringing popup (or, during a call, a small banner) for a call from a chat. */
export function IncomingCallPrompt({ call, inCall, onAccept, onDecline }: Props) {
  const label = `${call.callerName} is calling (${kindText(call)})`;
  if (inCall) {
    return (
      <div
        role="status"
        className="glass-strong fixed top-11 right-3 z-50 flex max-w-sm items-center gap-3 rounded-card border border-line p-3"
      >
        <Avatar name={call.callerName} size="sm" />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{label}</p>
          <p className="text-xs text-muted">Finish your current call first</p>
        </div>
        <button type="button" className="btn btn-primary btn-sm" disabled aria-label="Accept">
          Accept
        </button>
        <button
          type="button"
          className="btn btn-secondary-glass btn-sm"
          onClick={() => onDecline(call)}
        >
          Decline
        </button>
      </div>
    );
  }
  return (
    <Dialog
      size="sm"
      role="alertdialog"
      eyebrow="Incoming call"
      title={`Incoming ${kindText(call)}`}
      onClose={() => onDecline(call)}
      closeLabel="Dismiss"
      footer={
        <>
          <button
            type="button"
            className="btn btn-secondary-glass btn-sm"
            onClick={() => onDecline(call)}
          >
            Decline
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            data-autofocus=""
            onClick={() => onAccept(call)}
          >
            <span aria-hidden className="[&_svg]:size-4">
              {call.media === 'video' ? <CameraIcon /> : <PhoneIcon />}
            </span>
            Accept
          </button>
        </>
      }
    >
      <div role="status" className="flex items-center gap-3">
        <Avatar name={call.callerName} />
        <p className="text-base font-semibold break-words">{label}</p>
      </div>
    </Dialog>
  );
}
