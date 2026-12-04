import { useEffect, useRef, useState } from 'react';
import { formatRoomCode } from '@hostbridge/shared';
import { MAX_WATCHED_SHARES, type CallState, type ParticipantView } from '../realtime/types';
import { describeStatus } from '../realtime/errorMessages';
import { CameraIcon, MicIcon, PhoneDownIcon, ScreenIcon, CheckIcon, CopyIcon } from './Icons';
import { isStaged } from './layout';
import { SourcePicker } from './SourcePicker';
import { useIdle } from './useIdle';
import { RemoteAudio, ShareTile, VideoTile } from './VideoTile';

interface CallViewProps {
  state: CallState;
  roomCode: string;
  /** Whether the participants sidebar is shown (the toggle lives in the app header). */
  participantsOpen: boolean;
  /** The person pinned to the big tile, if any. */
  pinnedId: string | null;
  onPin(participantId: string | null): void;
  /** Locked view: hovering never brings the buttons, code or share messages back. */
  locked: boolean;
  onToggleMicrophone(): void;
  onToggleCamera(): void;
  onStartShare(): void;
  onStopShare(): void;
  onWatch(participantId: string): void;
  onUnwatch(participantId: string): void;
  onLeave(): void;
}

/** How many columns a grid of `count` tiles uses, so the tiles always fill the space. */
function columns(count: number): string {
  if (count <= 1) return 'grid-cols-1';
  if (count <= 2) return 'grid-cols-1 sm:grid-cols-2';
  if (count <= 4) return 'grid-cols-2';
  if (count <= 6) return 'grid-cols-2 lg:grid-cols-3';
  return 'grid-cols-3';
}

/** How long the control bar stays after the last movement (milliseconds). */
const CONTROLS_HIDE_MS = 3000;

export function CallView({
  state,
  roomCode,
  participantsOpen,
  pinnedId,
  onPin,
  locked,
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
  /** Which tile fills the whole window: `cam:<id>` or `share:<id>`. */
  const [maxKey, setMaxKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const toggleMax = (key: string) => setMaxKey((current) => (current === key ? null : key));

  useEffect(() => {
    if (!maxKey) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMaxKey(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maxKey]);

  async function copyCode() {
    try {
      await window.hostbridge.copyText(formatRoomCode(roomCode)); // the code as shown
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  const { active: awake, wake } = useIdle(CONTROLS_HIDE_MS);
  const active = awake && !locked;
  const sharers = remote.filter((participant) => participant.shareAvailable);
  const watched = sharers.filter((participant) => participant.shareTrack);
  const pinned = state.participants.find((participant) => participant.id === pinnedId) ?? null;
  const staged = isStaged(state, pinned?.id ?? null);
  /** Pinning needs someone to compare with. */
  const canPin = state.participants.length > 1;
  // A locked view shows no buttons, so no Pin buttons either.
  const pinFor = (participant: ParticipantView) =>
    canPin && !locked
      ? {
          pinned: participant.id === pinned?.id,
          onToggle: () => onPin(participant.id === pinned?.id ? null : participant.id),
        }
      : undefined;
  const stageCount = watched.length + (pinned ? 1 : 0);

  /** Click a sharer to show their screen; at the limit the one watched longest makes room. */
  function toggleShare(participant: ParticipantView) {
    if (participant.shareTrack) {
      onUnwatch(participant.id);
      return;
    }
    if (state.watching.length >= MAX_WATCHED_SHARES) {
      const oldest = state.watching[0];
      if (oldest !== undefined) onUnwatch(oldest);
    }
    onWatch(participant.id);
  }
  const shareFor = (participant: ParticipantView) =>
    participant.shareAvailable && !participant.isLocal
      ? { watching: participant.shareTrack !== null, onToggle: () => toggleShare(participant) }
      : undefined;

  /**
   * The participants sidebar, one for both layouts: small video tiles of everyone except the
   * pinned person, each with a Pin button. It is also the way to pin someone from the grid.
   */
  const sidebar = participantsOpen ? (
    <aside
      aria-label="Participants"
      className="flex min-h-0 w-40 shrink-0 flex-col gap-3 overflow-y-auto pb-20 [scrollbar-width:none]"
    >
      {state.participants
        .filter((participant) => participant.id !== pinned?.id)
        .map((participant) => (
          <VideoTile
            key={participant.id}
            participant={participant}
            compact
            maximized={maxKey === `cam:${participant.id}`}
            onToggleMaximize={() => toggleMax(`cam:${participant.id}`)}
            share={shareFor(participant)}
            pin={pinFor(participant)}
            hideLabel={locked}
          />
        ))}
    </aside>
  ) : null;

  // A short info line when someone starts sharing (instead of a standing "Watch" prompt).
  const [notice, setNotice] = useState<string | null>(null);
  const knownSharers = useRef<Set<string>>(new Set());
  useEffect(() => {
    const now = new Set(sharers.map((participant) => participant.id));
    const started = sharers.find((participant) => !knownSharers.current.has(participant.id));
    knownSharers.current = now;
    if (!started) return;
    setNotice(`${started.name} started sharing their screen`);
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [sharers]);
  const count = state.participants.length;

  return (
    <section
      aria-label="Call"
      onPointerMove={locked ? undefined : wake}
      onPointerDown={locked ? undefined : wake}
      onKeyDown={wake}
      className="relative flex min-h-0 flex-1 flex-col"
    >
      {/* Room code: a floating pill that fades with the control bar, so video gets the full height.
          On a narrow window it sits above the control bar instead of beside it, so they never overlap. */}
      <div
        className={`pointer-events-none absolute right-1 bottom-2 z-40 transition-opacity duration-300 focus-within:opacity-100 max-[1000px]:bottom-[5.5rem] ${active ? 'opacity-100' : 'opacity-0'}`}
      >
        <p
          className={`pill relative ${active ? 'pointer-events-auto' : 'focus-within:pointer-events-auto'}`}
        >
          <span className="label">Room code</span>
          <span className="font-mono tracking-widest text-accent select-all">
            {formatRoomCode(roomCode)}
          </span>
          <button
            type="button"
            onClick={() => void copyCode()}
            aria-label={copied ? 'Room code copied' : 'Copy room code'}
            title="Copy room code"
            className="grid h-6 w-6 place-items-center rounded-full text-muted transition hover:text-fg"
          >
            {copied ? <CheckIcon /> : <CopyIcon />}
          </button>
          {copied && (
            <span
              aria-live="polite"
              className="absolute right-0 bottom-full mb-2 animate-rise rounded-full bg-accent px-3 py-1 text-xs font-semibold text-accent-ink shadow-glow"
            >
              Copied
            </span>
          )}
        </p>
      </div>
      {state.status !== 'connected' && (
        <p
          role="status"
          className={`pill absolute top-1 right-1 z-40 ${state.status === 'reconnecting' ? 'border-warn text-warn' : 'text-muted'}`}
        >
          {describeStatus(state.status)}
        </p>
      )}

      {notice && !locked && (
        <p
          aria-live="polite"
          className="pill pointer-events-none absolute top-2 left-1/2 z-30 -translate-x-1/2 animate-rise"
        >
          {notice}
        </p>
      )}

      {staged ? (
        // Pinned stage on the left; people live in a collapsible sidebar on the right.
        <div className="relative flex min-h-0 flex-1 gap-3">
          <div
            aria-label={watched.length === 0 && pinned ? 'Pinned person' : 'Pinned screen'}
            className={`grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${columns(stageCount || 1)}`}
          >
            {watched.map((participant) => (
              <ShareTile
                key={participant.id}
                participant={participant}
                onUnwatch={() => onUnwatch(participant.id)}
                showControls={active}
                maximized={maxKey === `share:${participant.id}`}
                onToggleMaximize={() => toggleMax(`share:${participant.id}`)}
              />
            ))}
            {pinned && (
              <VideoTile
                participant={pinned}
                maximized={maxKey === `cam:${pinned.id}`}
                onToggleMaximize={() => toggleMax(`cam:${pinned.id}`)}
                share={shareFor(pinned)}
                pin={pinFor(pinned)}
                hideLabel={locked}
              />
            )}
            {state.sharing && watched.length === 0 && !pinned && (
              <div className="card grid place-items-center p-6 text-center">
                <div className="grid justify-items-center gap-3">
                  <span className="grid h-14 w-14 place-items-center rounded-full bg-accent text-accent-ink shadow-glow">
                    <ScreenIcon />
                  </span>
                  <p className="text-xl font-semibold">Everyone can see your screen now</p>
                  <button type="button" onClick={onStopShare} className="btn btn-danger">
                    Stop sharing
                  </button>
                </div>
              </div>
            )}
          </div>

          {sidebar}
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 gap-3">
          <div className={`grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${columns(count)}`}>
            {state.participants.map((participant) => (
              <VideoTile
                key={participant.id}
                participant={participant}
                maximized={maxKey === `cam:${participant.id}`}
                onToggleMaximize={() => toggleMax(`cam:${participant.id}`)}
                share={shareFor(participant)}
                pin={pinFor(participant)}
                hideLabel={locked}
              />
            ))}
          </div>
          {sidebar}
        </div>
      )}
      {remote.map((participant) => (
        <RemoteAudio key={participant.id} participant={participant} />
      ))}
      {remote.length === 0 && (
        <p className="pointer-events-none absolute inset-x-0 top-1/2 z-20 text-center text-muted">
          Waiting for others to join…
        </p>
      )}

      {/* Floating control bar: shows on movement, hides when idle, takes no space of its own.
          The icons show their own state (gold = on, slashed = off). Keyboard focus keeps it open. */}
      <div
        className={`pointer-events-none absolute inset-x-0 bottom-2 z-40 flex justify-center transition-opacity duration-300 focus-within:opacity-100 ${active ? 'opacity-100' : 'opacity-0'}`}
      >
        <div
          className={`card flex items-center gap-3 rounded-full px-4 py-2 ${active ? 'pointer-events-auto' : 'pointer-events-none focus-within:pointer-events-auto'}`}
        >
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
