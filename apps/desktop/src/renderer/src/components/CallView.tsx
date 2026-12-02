import type { CallState } from '../realtime/types';
import { describeStatus } from '../realtime/errorMessages';
import { useState } from 'react';
import { CameraIcon, MicIcon, PhoneDownIcon, ScreenIcon } from './Icons';
import { SourcePicker } from './SourcePicker';
import { RemoteAudio, ShareTile, VideoTile } from './VideoTile';

interface CallViewProps {
  state: CallState;
  roomCode: string;
  onToggleMicrophone(): void;
  onToggleCamera(): void;
  onStartShare(): void;
  onStopShare(): void;
  onWatch(participantId: string): void;
  onUnwatch(participantId: string): void;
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
  onStartShare,
  onStopShare,
  onWatch,
  onUnwatch,
  onLeave,
}: CallViewProps) {
  const remote = state.participants.filter((participant) => !participant.isLocal);
  const [picking, setPicking] = useState(false);
  const sharers = remote.filter((participant) => participant.shareAvailable);
  const watched = sharers.filter((participant) => participant.shareTrack);
  const offers = sharers.filter((participant) => !participant.shareTrack);
  const staged = state.sharing || watched.length > 0;
  const [stripOpen, setStripOpen] = useState(true);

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

      {state.sharing && (
        <p className="pill mx-auto border-accent text-accent">
          <span aria-hidden className="dot bg-accent" />
          You are sharing your screen
          <button type="button" onClick={onStopShare} className="font-semibold underline">
            Stop sharing
          </button>
        </p>
      )}

      {offers.length > 0 && (
        <div
          aria-label="Screen shares"
          className="mx-auto grid w-full max-w-5xl gap-3 sm:grid-cols-2"
        >
          {offers.map((participant) => (
            <div key={participant.id} className="card flex items-center justify-between gap-4 p-4">
              <span className="truncate">{participant.name} is sharing their screen</span>
              <button
                type="button"
                onClick={() => onWatch(participant.id)}
                aria-label={`Watch ${participant.name}'s screen`}
                className="btn btn-secondary"
              >
                Watch
              </button>
            </div>
          ))}
        </div>
      )}

      {staged ? (
        <>
          {/* Pinned stage: shares fill the view; people move to a small strip below. */}
          <div
            aria-label="Pinned screen"
            className={`mx-auto grid w-full gap-4 ${watched.length > 1 ? 'max-w-6xl lg:grid-cols-2' : 'max-w-5xl'}`}
          >
            {watched.map((participant) => (
              <ShareTile
                key={participant.id}
                participant={participant}
                onUnwatch={() => onUnwatch(participant.id)}
              />
            ))}
            {state.sharing && watched.length === 0 && (
              <div className="card grid aspect-video place-items-center p-8 text-center">
                <div className="grid justify-items-center gap-3">
                  <span className="grid h-16 w-16 place-items-center rounded-full bg-accent text-accent-ink shadow-glow">
                    <ScreenIcon />
                  </span>
                  <p className="text-xl font-semibold">Everyone can see your screen now</p>
                  <p className="text-sm text-muted">Use Stop sharing in the bar below when done.</p>
                </div>
              </div>
            )}
          </div>

          <div className="mx-auto grid w-full max-w-5xl gap-3">
            <button
              type="button"
              onClick={() => setStripOpen(!stripOpen)}
              aria-expanded={stripOpen}
              className="pill mx-auto text-muted hover:text-fg"
            >
              {stripOpen ? 'Hide participants' : `Show participants (${count})`}
            </button>
            {stripOpen && (
              <div className="flex justify-center gap-3 overflow-x-auto pb-1">
                {state.participants.map((participant) => (
                  <VideoTile key={participant.id} participant={participant} compact />
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div className={`mx-auto grid w-full max-w-5xl grid-cols-1 gap-4 ${cols}`}>
          {state.participants.map((participant) => (
            <VideoTile key={participant.id} participant={participant} />
          ))}
        </div>
      )}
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
          onClick={state.sharing ? onStopShare : () => setPicking(true)}
          aria-pressed={state.sharing}
          aria-label={state.sharing ? 'Stop sharing' : 'Share screen'}
          title={state.sharing ? 'Stop sharing' : 'Share screen'}
          className={`ctl ${state.sharing ? 'ctl-on' : ''}`}
        >
          <ScreenIcon off={state.sharing} />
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
      {picking && (
        <SourcePicker
          onClose={() => setPicking(false)}
          onChosen={() => {
            setPicking(false);
            onStartShare();
          }}
        />
      )}
    </section>
  );
}
