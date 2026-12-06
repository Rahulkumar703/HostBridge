import {
  lazy,
  Suspense,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useStableCallback } from '../hooks/useStableCallback';
import { buildJoinLink, formatRoomCode } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import { RoomSwitches } from './RoomSwitches';
import { MAX_WATCHED_SHARES, type CallState, type ParticipantView } from '../realtime/types';
import { describeStatus } from '../realtime/errorMessages';
import {
  playPeerLost,
  playReconnected,
  playReconnecting,
  RECONNECT_TONE_INTERVAL_MS,
} from '../realtime/reconnectTone';
import {
  CameraIcon,
  MicIcon,
  PhoneDownIcon,
  ScreenIcon,
  SpeakerIcon,
  CheckIcon,
  CopyIcon,
} from './Icons';
import { CallSidebar, type SidebarTab } from './CallSidebar';
import type { ChatSource } from './chatSource';
import { FitCell } from './FitCell';
import { isStaged } from './layout';
import { useIdle } from './useIdle';
import { RemoteAudio, ShareTile, VideoTile } from './VideoTile';

interface CallViewProps {
  state: CallState;
  roomCode: string;
  /** Whether the right sidebar is shown (the toggles live in the app header). */
  participantsOpen: boolean;
  sidebarTab: SidebarTab;
  chat: ChatSource;
  /** The person pinned to the big tile, if any. */
  pinnedId: string | null;
  onPin(participantId: string | null): void;
  /** Locked view: hovering never brings the buttons, code or share messages back. */
  locked: boolean;
  /**
   * The subtitle panel: fixed height, in flow below the video row (the video shrinks for it).
   * It receives the room code pill to show in its header (null while the sidebar holds the code).
   */
  subtitleBar?: (codePill: ReactNode, controlsVisible: boolean) => ReactNode;
  /** The panel is showing: the floating code pill moves into it, so it never needs its own row. */
  subtitlesShown?: boolean;
  /** Set only for the room's owner: the room switches and the Remove buttons. */
  owner: { code: string; rooms: RoomsApi; getAccessToken(): Promise<string | null> } | null;
  onToggleMicrophone(): void;
  onToggleCamera(): void;
  onStartShare(withAudio: boolean): void;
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

const SourcePicker = lazy(() =>
  import('./SourcePicker').then((module) => ({ default: module.SourcePicker })),
);

/** How long the control bar stays after the last movement (milliseconds). */
const CONTROLS_HIDE_MS = 3000;

export function CallView({
  state,
  roomCode,
  participantsOpen,
  sidebarTab,
  chat,
  pinnedId,
  onPin,
  locked,
  subtitleBar,
  subtitlesShown = false,
  owner,
  onToggleMicrophone,
  onToggleCamera,
  onStartShare,
  onStopShare,
  onWatch,
  onUnwatch,
  onLeave,
}: CallViewProps) {
  const remote = state.participants.filter((participant) => !participant.isLocal);
  // Only the list of people with subtitles on: a chat message does not re-render the call.
  const subtitleIds = useSyncExternalStore(chat.subscribe, () => chat.getSnapshot().subtitlesOn);
  const [picking, setPicking] = useState(false);
  /** Which tile fills the whole window: `cam:<id>` or `share:<id>`. */
  const [maxKey, setMaxKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  /** All incoming sound silenced on this PC only; call UI state, gone when the call view closes. */
  const [soundMuted, setSoundMuted] = useState(false);
  const toggleMax = (key: string) => setMaxKey((current) => (current === key ? null : key));
  // Stable identities, so a memoized tile re-renders only when what it shows changes.
  const toggleCam = useStableCallback((id: string) => toggleMax(`cam:${id}`));
  const toggleShareMax = useStableCallback((id: string) => toggleMax(`share:${id}`));
  const pinStable = useStableCallback((id: string | null) => onPin(id));
  const unwatchStable = useStableCallback((id: string) => onUnwatch(id));
  const removeStable = useStableCallback((id: string) => {
    if (!owner) return;
    void (async () => {
      try {
        const token = await owner.getAccessToken();
        if (!token) throw new Error('signed out');
        await owner.rooms.removeParticipant(owner.code, id, token);
      } catch {
        setNotice('Could not remove that person. Try again.');
        setTimeout(() => setNotice(null), 6000);
      }
    })();
  });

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
      // The text shown is only the code; what is copied is the whole invite link.
      await window.hostbridge.copyText(buildJoinLink(roomCode) ?? formatRoomCode(roomCode));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  // A soft beep while this PC is reconnecting; one blip when someone else drops; one when back.
  const reconnecting = state.status === 'reconnecting';
  useEffect(() => {
    if (!reconnecting) return;
    playReconnecting();
    const timer = setInterval(playReconnecting, RECONNECT_TONE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [reconnecting]);
  const previousStatus = useRef(state.status);
  useEffect(() => {
    if (previousStatus.current === 'reconnecting' && state.status === 'connected')
      playReconnected();
    previousStatus.current = state.status;
  }, [state.status]);
  const lostCount = remote.filter((participant) => participant.connectionLost).length;
  const previousLost = useRef(0);
  useEffect(() => {
    if (lostCount > previousLost.current) playPeerLost();
    previousLost.current = lostCount;
  }, [lostCount]);

  const { active: awake, wake } = useIdle(CONTROLS_HIDE_MS);
  const active = awake && !locked;
  const sharers = remote.filter((participant) => participant.shareAvailable);
  const watched = sharers.filter((participant) => participant.shareTrack);
  const pinned = state.participants.find((participant) => participant.id === pinnedId) ?? null;
  const staged = isStaged(state, pinned?.id ?? null);
  /** Pinning needs someone to compare with. */
  const canPin = state.participants.length > 1;
  // A locked view shows no buttons, so no Pin buttons either.
  const canPinNow = canPin && !locked;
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
  const toggleShareStable = useStableCallback(toggleShare);

  /** The room code with its copy button (floating pill, or the row at the bottom of the sidebar). */
  const codePill = (extra: string) => (
    <p className={`pill relative ${extra}`}>
      <span className="contents">
        {/* Narrow window: the word is kept for screen readers only, so the pill stays short and
            never covers a tile's name label. */}
        <span className="label max-[1000px]:sr-only">Room code</span>
        <span className="font-mono tracking-widest text-accent select-all">
          {formatRoomCode(roomCode)}
        </span>
      </span>
      <button
        type="button"
        onClick={() => void copyCode()}
        aria-label={copied ? 'Invite link copied' : 'Copy invite link'}
        title="Copy invite link"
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
  );

  /**
   * The participants sidebar, one for both layouts: small video tiles of everyone except the
   * pinned person, each with a Pin button. It is also the way to pin someone from the grid.
   */
  const sidebar = participantsOpen ? (
    <CallSidebar
      tab={sidebarTab}
      chat={chat}
      isOwner={owner !== null}
      controls={
        owner ? (
          <RoomSwitches
            code={owner.code}
            rooms={owner.rooms}
            getAccessToken={owner.getAccessToken}
            chat={chat}
          />
        ) : null
      }
      subtitlesShown={subtitlesShown}
      roomCode={codePill(
        'w-full justify-between gap-1.5 px-3 whitespace-nowrap [&_.font-mono]:tracking-wide',
      )}
      // Built only while the people tab shows, so no tile decodes video behind the chat.
      people={
        sidebarTab === 'people'
          ? state.participants
              .filter((participant) => participant.id !== pinned?.id)
              .map((participant) => (
                <VideoTile
                  key={participant.id}
                  participant={participant}
                  compact
                  maximized={maxKey === `cam:${participant.id}`}
                  onToggleMaximize={toggleCam}
                  canShare={participant.shareAvailable && !participant.isLocal}
                  onToggleShare={toggleShareStable}
                  canPin={canPin}
                  pinned={participant.id === pinned?.id}
                  onPin={pinStable}
                  subtitlesOn={subtitleIds.includes(participant.id)}
                  onRemove={owner ? removeStable : undefined}
                />
              ))
          : null
      }
    />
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
          On a narrow window it sits above the control bar instead of beside it, so they never overlap.
          While the sidebar is open the code is a row at the top of the chat view (none in the people view). */}
      {!participantsOpen && !subtitlesShown && (
        <div
          className={`pointer-events-none absolute right-1 bottom-2 z-40 transition-opacity duration-300 focus-within:opacity-100 max-[1000px]:bottom-[5.5rem] ${active ? 'opacity-100' : 'opacity-0'}`}
        >
          {codePill(active ? 'pointer-events-auto' : 'focus-within:pointer-events-auto')}
        </div>
      )}
      {state.status === 'reconnecting' && (
        // Blurs the whole call while this PC has no connection (the pill below says why).
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-scrim/40 backdrop-blur-md"
        >
          <span className="pill border-warn text-warn">Connecting…</span>
        </div>
      )}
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

      {remote.length === 0 && (
        // In normal flow above the video row, so it can never cover a tile, the share card, the
        // sidebar or the control bar. It is the one status line unless a connection pill is shown.
        <p
          role={state.status === 'connected' ? 'status' : undefined}
          data-testid="waiting-note"
          className="pill pointer-events-none mb-2 shrink-0 self-center text-muted"
        >
          Waiting for others to join…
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
              <FitCell key={participant.id}>
                <ShareTile
                  participant={participant}
                  onUnwatch={unwatchStable}
                  showControls={active}
                  muted={soundMuted}
                  maximized={maxKey === `share:${participant.id}`}
                  onToggleMaximize={toggleShareMax}
                />
              </FitCell>
            ))}
            {pinned && (
              <FitCell>
                <VideoTile
                  participant={pinned}
                  maximized={maxKey === `cam:${pinned.id}`}
                  onToggleMaximize={toggleCam}
                  canShare={pinned.shareAvailable && !pinned.isLocal}
                  onToggleShare={toggleShareStable}
                  canPin={canPinNow}
                  pinned
                  onPin={pinStable}
                  hideLabel={locked}
                  subtitlesOn={subtitleIds.includes(pinned.id)}
                />
              </FitCell>
            )}
            {state.sharing && watched.length === 0 && !pinned && (
              // Bottom padding reserves the floating control bar's height, so the button always clears it.
              <div
                data-testid="own-share-card"
                className={`card grid min-h-0 place-items-center overflow-auto px-4 pt-2 text-center ${participantsOpen ? 'pb-24' : 'pb-24 max-[1000px]:pb-32'}`}
              >
                <div className="grid justify-items-center gap-2">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-accent text-accent-ink shadow-glow">
                    <ScreenIcon />
                  </span>
                  <p className="text-base font-semibold">Everyone can see your screen now</p>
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
              <FitCell key={participant.id}>
                <VideoTile
                  participant={participant}
                  maximized={maxKey === `cam:${participant.id}`}
                  onToggleMaximize={toggleCam}
                  canShare={participant.shareAvailable && !participant.isLocal}
                  onToggleShare={toggleShareStable}
                  canPin={canPinNow}
                  pinned={participant.id === pinned?.id}
                  onPin={pinStable}
                  hideLabel={locked}
                  subtitlesOn={subtitleIds.includes(participant.id)}
                />
              </FitCell>
            ))}
          </div>
          {sidebar}
        </div>
      )}
      {subtitleBar?.(
        !participantsOpen && subtitlesShown
          ? codePill('shrink-0 gap-1.5 px-2 py-0.5 text-xs [&_.font-mono]:tracking-wide')
          : null,
        active,
      )}
      {remote.map((participant) => (
        <RemoteAudio key={participant.id} participant={participant} muted={soundMuted} />
      ))}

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
            onClick={() => setSoundMuted((current) => !current)}
            aria-pressed={!soundMuted}
            aria-label={soundMuted ? 'Unmute call sound' : 'Mute call sound'}
            title={soundMuted ? 'Unmute call sound' : 'Mute call sound'}
            className={`ctl ${soundMuted ? '' : 'ctl-on'}`}
          >
            <SpeakerIcon off={soundMuted} />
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
        <Suspense fallback={null}>
          <SourcePicker
            onClose={() => setPicking(false)}
            onChosen={(withAudio) => {
              setPicking(false);
              onStartShare(withAudio);
            }}
          />
        </Suspense>
      )}
    </section>
  );
}
