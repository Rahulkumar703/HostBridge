import type { CallState } from '../realtime/types';
import { describeStatus } from '../realtime/errorMessages';
import { RemoteAudio, VideoTile } from './VideoTile';

interface CallViewProps {
  state: CallState;
  roomCode: string;
  onToggleMicrophone(): void;
  onToggleCamera(): void;
  onLeave(): void;
}

/** A small filled dot when something is being sent, an empty ring when it is off. */
function Dot({ on }: { on: boolean }) {
  return <span aria-hidden className={`dot ${on ? 'bg-fg' : 'border border-muted'}`} />;
}

export function CallView({
  state,
  roomCode,
  onToggleMicrophone,
  onToggleCamera,
  onLeave,
}: CallViewProps) {
  const remote = state.participants.filter((participant) => !participant.isLocal);

  return (
    <section aria-label="Call" className="mt-8 grid gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <p className="pill">
          <span className="text-muted">Room code</span>
          <span className="font-mono tracking-widest select-all">{roomCode}</span>
        </p>
        <p
          role="status"
          className={`pill ${state.status === 'reconnecting' ? 'border-warn text-warn' : 'text-muted'}`}
        >
          {describeStatus(state.status)}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {state.participants.map((participant) => (
          <VideoTile key={participant.id} participant={participant} />
        ))}
      </div>
      {remote.map((participant) => (
        <RemoteAudio key={participant.id} participant={participant} />
      ))}
      {remote.length === 0 && <p className="text-center text-muted">Waiting for others to join…</p>}

      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onToggleMicrophone}
          aria-pressed={state.micEnabled}
          className={`btn ${state.micEnabled ? 'btn-primary' : 'btn-secondary'}`}
        >
          {state.micEnabled ? 'Turn microphone off' : 'Turn microphone on'}
        </button>
        <button
          type="button"
          onClick={onToggleCamera}
          aria-pressed={state.cameraEnabled}
          className={`btn ${state.cameraEnabled ? 'btn-primary' : 'btn-secondary'}`}
        >
          {state.cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
        </button>
        <button type="button" onClick={onLeave} className="btn btn-danger">
          Leave
        </button>
      </div>

      {/* Visible state of what is being sent (FR-11), while the window is visible. */}
      <div
        aria-label="What you are sharing"
        className="flex flex-wrap items-center justify-center gap-2"
      >
        <span className={`pill ${state.micEnabled ? '' : 'text-muted'}`}>
          <Dot on={state.micEnabled} />
          Microphone: {state.micEnabled ? 'sending' : 'off'}
        </span>
        <span className={`pill ${state.cameraEnabled ? '' : 'text-muted'}`}>
          <Dot on={state.cameraEnabled} />
          Camera: {state.cameraEnabled ? 'sending' : 'off'}
        </span>
      </div>
    </section>
  );
}
