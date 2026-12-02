import type { CallState } from '../realtime/types';
import { describeStatus } from '../realtime/errorMessages';
import { CameraIcon, MicIcon, PhoneDownIcon } from './Icons';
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
  return <span aria-hidden className={`dot ${on ? 'bg-accent' : 'border border-muted'}`} />;
}

export function CallView({
  state,
  roomCode,
  onToggleMicrophone,
  onToggleCamera,
  onLeave,
}: CallViewProps) {
  const remote = state.participants.filter((participant) => !participant.isLocal);

  const count = state.participants.length;
  const cols =
    count <= 1 ? 'grid-cols-1' : count <= 4 ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3';

  return (
    <section aria-label="Call" className="grid animate-rise gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="pill">
          <span className="label">Room code</span>
          <span className="font-mono tracking-widest text-accent select-all">{roomCode}</span>
        </p>
        <p
          role="status"
          className={`pill ${state.status === 'reconnecting' ? 'border-warn text-warn' : 'text-muted'}`}
        >
          {describeStatus(state.status)}
        </p>
      </div>

      <div className={`mx-auto grid w-full max-w-5xl grid-cols-1 gap-4 ${cols}`}>
        {state.participants.map((participant) => (
          <VideoTile key={participant.id} participant={participant} />
        ))}
      </div>
      {remote.map((participant) => (
        <RemoteAudio key={participant.id} participant={participant} />
      ))}
      {remote.length === 0 && <p className="text-center text-muted">Waiting for others to join…</p>}

      {/* Meet-style control bar: round icon buttons, filled gold = sending, raised dark = off. */}
      <div className="card mx-auto flex items-center justify-center gap-4 rounded-full px-6 py-3">
        <button
          type="button"
          onClick={onToggleMicrophone}
          aria-pressed={state.micEnabled}
          aria-label={state.micEnabled ? 'Turn microphone off' : 'Turn microphone on'}
          title={state.micEnabled ? 'Turn microphone off' : 'Turn microphone on'}
          className={`ctl ${state.micEnabled ? 'ctl-on' : ''}`}
        >
          <MicIcon off={!state.micEnabled} />
        </button>
        <button
          type="button"
          onClick={onToggleCamera}
          aria-pressed={state.cameraEnabled}
          aria-label={state.cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
          title={state.cameraEnabled ? 'Turn camera off' : 'Turn camera on'}
          className={`ctl ${state.cameraEnabled ? 'ctl-on' : ''}`}
        >
          <CameraIcon off={!state.cameraEnabled} />
        </button>
        <button
          type="button"
          onClick={onLeave}
          aria-label="Leave"
          title="Leave"
          className="ctl ctl-end"
        >
          <PhoneDownIcon />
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
