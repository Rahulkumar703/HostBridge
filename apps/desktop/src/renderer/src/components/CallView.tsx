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
import { Tooltip } from './ui/Tooltip';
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
  SlidersIcon,
} from './Icons';
import type { CallQuality } from '../realtime/callQuality';
import { QualityDialog } from './QualityDialog';
import { QualityContext } from './tileQuality';
import { LensFilter } from './ui/LensFilter';
import { CallSidebar, type SidebarTab } from './CallSidebar';
import type { ChatSource } from './chatSource';
import { FitCell } from './FitCell';
import { canPinMore, isStaged, stageColumns } from './layout';
import { useIdle } from './useIdle';
import { RemoteAudio, ShareTile, VideoTile } from './VideoTile';

interface CallViewProps {
  state: CallState;
  roomCode: string;
  /** Whether the right sidebar is shown (the toggles live in the app header). */
  participantsOpen: boolean;
  sidebarTab: SidebarTab;
  chat: ChatSource;
  /** People pinned to the main area (they share it equally). */
  pinnedIds: readonly string[];
  /** Pins this person, or unpins them when already pinned. */
  onTogglePin(participantId: string): void;
  /**
   * Locked view: only the video tiles remain. No control bar, sidebar, room code, notices, pin or
   * full-window buttons, names or share badges. Pins are kept; unlocking restores everything.
   */
  locked: boolean;
  /** Told whenever a tile enters or leaves full-window mode (the app shows its status pill). */
  onFullWindowChange?(full: boolean): void;
  /**
   * The subtitle panel: fixed height, in flow below the video row (the video shrinks for it).
   * It receives the room code pill to show in its header (null while the sidebar holds the code).
   */
  subtitleBar?: (
    codePill: ReactNode,
    controlsVisible: boolean,
    onFullChange: (full: boolean) => void,
  ) => ReactNode;
  /** The panel is showing: the floating code pill moves into it, so it never needs its own row. */
  subtitlesShown?: boolean;
  /** Set only for the room's owner: the room switches and the Remove buttons. */
  owner: {
    code: string;
    selfIdentity?: string;
    rooms: RoomsApi;
    getAccessToken(): Promise<string | null>;
  } | null;
  onToggleMicrophone(): void;
  onToggleCamera(): void;
  onStartShare(withAudio: boolean): void;
  onStopShare(): void;
  onWatch(participantId: string): void;
  onUnwatch(participantId: string): void;
  onLeave(): void;
  /** Video quality choices (ADR-0031). Absent: no Quality button, no per-tile menu. */
  quality?: CallQuality;
  /** Optional: lets the side panel's own People / Chat tabs switch the tab. */
  onSidebarTabChange?(tab: SidebarTab): void;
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

/** Call bar buttons are icon-only circles; the words live in a hover/focus tooltip and aria-label. */
const CTL = 'short:h-10 short:w-10';

/** How long the control bar stays after the last movement (milliseconds). */
const CONTROLS_HIDE_MS = 3000;

/** How long a short notice (someone started sharing) stays (milliseconds). */
const NOTICE_MS = 4000;

export function CallView({
  state,
  roomCode,
  participantsOpen,
  sidebarTab,
  chat,
  pinnedIds,
  onTogglePin,
  locked,
  onFullWindowChange,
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
  quality,
  onSidebarTabChange,
}: CallViewProps) {
  const [qualityOpen, setQualityOpen] = useState(false);
  const remote = state.participants.filter((participant) => !participant.isLocal);
  // Only the list of people with subtitles on: a chat message does not re-render the call.
  const [subsFull, setSubsFull] = useState(false);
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
  const pinStable = useStableCallback((id: string) => onTogglePin(id));
  const unwatchStable = useStableCallback((id: string) => onUnwatch(id));

  // Locking never leaves a tile filling the window (its exit button is hidden while locked).
  useEffect(() => {
    if (locked) setMaxKey(null);
  }, [locked]);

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
  const active = awake;
  // A full-window tile: the interaction chrome (control bar, code pill) is hidden
  // with display:none (so it is unreachable by keyboard) and reserves no space.
  // Locked: the same chrome is hidden too, plus the sidebar, notices and every tile button.
  const chromeHidden = maxKey !== null || locked;
  const tileFull = maxKey !== null;
  useEffect(() => {
    onFullWindowChange?.(tileFull);
    return () => onFullWindowChange?.(false);
  }, [tileFull, onFullWindowChange]);
  const sharers = remote.filter((participant) => participant.shareAvailable);
  const watched = sharers.filter((participant) => participant.shareTrack);
  const pinnedList = pinnedIds
    .map((id) => state.participants.find((participant) => participant.id === id))
    .filter((participant): participant is ParticipantView => participant !== undefined);
  const staged = isStaged(state, pinnedIds);
  /** Pinning needs someone to compare with. */
  const canPin = state.participants.length > 1;
  const stageCount = watched.length + pinnedList.length;
  /** The 5th tile in the main area is refused: the Pin buttons of unpinned tiles are disabled. */
  const pinFull = !canPinMore(stageCount);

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
    <p className={`pill-glass relative ${extra}`}>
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
          className="absolute right-0 bottom-full mb-2 animate-rise gold-glass rounded-full px-3 py-1 text-xs font-semibold text-accent-ink"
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
  const sidebar =
    participantsOpen && !locked ? (
      <CallSidebar
        tab={sidebarTab}
        chat={chat}
        isOwner={owner !== null}
        {...(owner ? { historyCode: owner.code } : {})}
        // The Admin tab exists for the host only; it mounts (and loads) only while it shows.
        admin={
          owner ? (
            <RoomSwitches
              code={owner.code}
              rooms={owner.rooms}
              getAccessToken={owner.getAccessToken}
              selfIdentity={owner.selfIdentity}
              chat={chat}
            />
          ) : undefined
        }
        onTabChange={onSidebarTabChange}
        roomCode={codePill(
          'w-full justify-between gap-1.5 px-3 whitespace-nowrap [&_.font-mono]:tracking-wide',
        )}
        // Built only while the people tab shows, so no tile decodes video behind the chat.
        people={
          sidebarTab === 'people'
            ? state.participants
                .filter((participant) => !pinnedIds.includes(participant.id))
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
                    pinDisabled={pinFull}
                    pinned={false}
                    onPin={pinStable}
                    hideLabel={locked}
                    subtitlesOn={subtitleIds.includes(participant.id)}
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
    if (started) setNotice(`${started.name} started sharing their screen`);
    // `sharers` is a new array every render; the participant list is what really changes.
  }, [state.participants]);
  // One timer per shown notice; it is cleared when the notice changes or the view closes.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const count = state.participants.length;
  // The floating control bar floats over the bottom edge: room is kept only while it shows.
  const rowPad = active && !subtitlesShown && !chromeHidden ? 'pb-24 short:pb-[4.5rem]' : '';
  // Subtitles stretched over the whole call area: the tiles and sidebar are hidden (display:none),
  // not unmounted, so every subscription and the RemoteAudio elements keep running.
  const rowHide = subsFull && subtitlesShown ? 'hidden' : '';
  // The room code floats in the control bar's row (bottom right). On a narrow window the bar moves
  // left to leave it room, so they never overlap and the code stays in the same row.
  const codeFloating = !participantsOpen && !subtitlesShown && !chromeHidden;

  return (
    <QualityContext.Provider value={quality ?? null}>
      <section
        aria-label="Call"
        onPointerMove={wake}
        onPointerDown={wake}
        onKeyDown={wake}
        className="relative flex min-h-0 flex-1 flex-col"
      >
        {/* Room code: a floating pill that fades with the control bar, so video gets the full height.
          On a narrow window the control bar shifts left so the code stays in the same row without overlap.
          While the sidebar is open the code is a row at the top of the chat view (none in the people view). */}
        {codeFloating && (
          <div
            className={`pointer-events-none absolute right-1 bottom-2 z-40 transition-opacity duration-300 focus-within:opacity-100 ${active ? 'opacity-100' : 'opacity-0'}`}
          >
            {codePill(active ? 'pointer-events-auto' : 'focus-within:pointer-events-auto')}
          </div>
        )}
        {state.status === 'reconnecting' && (
          // Blurs the whole call while this PC has no connection (the pill below says why).
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-scrim/60"
          >
            <span className="pill-glass border-warn text-warn">Connecting…</span>
          </div>
        )}
        {state.status !== 'connected' && (
          <p
            role="status"
            className={`pill-glass absolute top-1 right-1 z-40 ${state.status === 'reconnecting' ? 'border-warn text-warn' : 'text-muted'}`}
          >
            {describeStatus(state.status)}
          </p>
        )}

        {notice && !locked && (
          <p
            aria-live="polite"
            className="glass pointer-events-none absolute top-2 left-1/2 rounded-full px-3.5 py-1.5 text-sm z-30 -translate-x-1/2 animate-rise"
          >
            {notice}
          </p>
        )}

        {remote.length === 0 && !(subsFull && subtitlesShown) && (
          // In normal flow above the video row, so it can never cover a tile, the share card, the
          // sidebar or the control bar. It is the one status line unless a connection pill is shown.
          <p
            role={state.status === 'connected' ? 'status' : undefined}
            data-testid="waiting-note"
            className="pill-glass pointer-events-none mb-2 shrink-0 self-center text-muted"
          >
            Waiting for others to join…
          </p>
        )}

        {staged ? (
          // Pinned stage on the left; people live in a collapsible sidebar on the right.
          <div
            data-testid="video-row"
            className={`relative flex min-h-0 flex-1 items-stretch gap-3 ${rowPad} ${rowHide}`}
          >
            <div
              aria-label={
                watched.length === 0 && pinnedList.length > 0 ? 'Pinned person' : 'Pinned screen'
              }
              className={`grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${stageColumns(stageCount || 1)}`}
            >
              {watched.map((participant) => (
                <FitCell fill key={participant.id}>
                  <ShareTile
                    participant={participant}
                    onUnwatch={unwatchStable}
                    showControls={active}
                    quiet={locked}
                    muted={soundMuted}
                    maximized={maxKey === `share:${participant.id}`}
                    onToggleMaximize={toggleShareMax}
                  />
                </FitCell>
              ))}
              {pinnedList.map((pinned) => (
                <FitCell fill key={pinned.id}>
                  <VideoTile
                    participant={pinned}
                    maximized={maxKey === `cam:${pinned.id}`}
                    onToggleMaximize={toggleCam}
                    canShare={pinned.shareAvailable && !pinned.isLocal}
                    onToggleShare={toggleShareStable}
                    canPin={canPin}
                    pinned
                    onPin={pinStable}
                    hideLabel={locked}
                    subtitlesOn={subtitleIds.includes(pinned.id)}
                  />
                </FitCell>
              ))}
              {state.sharing && watched.length === 0 && pinnedList.length === 0 && (
                // Bottom padding reserves the floating control bar's height, so the button always clears it.
                <div
                  data-testid="own-share-card"
                  className={`row-glass rounded-card grid min-h-0 place-items-center overflow-auto px-4 pt-2 text-center ${chromeHidden ? 'pb-2' : participantsOpen ? 'pb-24' : 'pb-24 max-[1000px]:pb-32'}`}
                >
                  <div className="grid justify-items-center gap-2">
                    <span className="grid h-10 w-10 place-items-center gold-glass rounded-full text-accent-ink">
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
          <div
            data-testid="video-row"
            className={`relative flex min-h-0 flex-1 items-stretch gap-3 ${rowPad} ${rowHide}`}
          >
            <div className={`grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${columns(count)}`}>
              {state.participants.map((participant) => (
                <FitCell fill key={participant.id}>
                  <VideoTile
                    participant={participant}
                    maximized={maxKey === `cam:${participant.id}`}
                    onToggleMaximize={toggleCam}
                    canShare={participant.shareAvailable && !participant.isLocal}
                    onToggleShare={toggleShareStable}
                    canPin={canPin}
                    pinDisabled={pinFull}
                    pinned={false}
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
        {/* Locked: the subtitle panel stays visible (and can still go full area); the room code pill goes. */}
        <div className="contents">
          {subtitleBar?.(
            !participantsOpen && subtitlesShown && !locked
              ? codePill('shrink-0 gap-1.5 px-2 py-0.5 text-xs [&_.font-mono]:tracking-wide')
              : null,
            active,
            setSubsFull,
          )}
        </div>
        {remote.map((participant) => (
          <RemoteAudio key={participant.id} participant={participant} muted={soundMuted} />
        ))}

        <LensFilter />
        {/* Floating control bar: shows on movement, hides when idle, takes no space of its own.
          The icons show their own state (gold = on, slashed = off). Keyboard focus keeps it open. */}
        <div
          data-testid="control-bar"
          hidden={chromeHidden}
          className={`pointer-events-none z-40 justify-center transition-opacity duration-300 focus-within:opacity-100 ${chromeHidden ? 'hidden' : 'flex'} ${subtitlesShown ? 'relative shrink-0 pt-2 pb-1' : 'absolute inset-x-0 bottom-2'} ${codeFloating ? 'max-[1000px]:pr-44' : ''} ${active ? 'opacity-100' : 'opacity-0'}`}
        >
          <div
            role="toolbar"
            aria-label="Call controls"
            className={`glass-strong glass-lens flex items-center gap-4 rounded-full px-3 py-2 short:gap-2 short:py-1 ${active ? 'pointer-events-auto' : 'pointer-events-none focus-within:pointer-events-auto'}`}
          >
            <div className="flex items-center gap-2">
              <Tooltip
                id="tip-mic"
                label={
                  !state.micAllowed
                    ? 'The host turned microphones off'
                    : state.micEnabled
                      ? 'Mic on'
                      : 'Mic off'
                }
              >
                <button
                  type="button"
                  onClick={onToggleMicrophone}
                  disabled={!state.micAllowed}
                  aria-pressed={state.micEnabled}
                  aria-label={
                    !state.micAllowed
                      ? 'Microphone off, the host turned microphones off'
                      : state.micEnabled
                        ? 'Turn microphone off'
                        : 'Turn microphone on'
                  }
                  aria-describedby="tip-mic"
                  className={`${state.micEnabled ? 'ctl-glass-on' : 'ctl-glass'} ${CTL} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <MicIcon off={!state.micEnabled} />
                </button>
              </Tooltip>
              <Tooltip
                id="tip-cam"
                label={
                  !state.cameraAllowed
                    ? 'The host turned cameras off'
                    : state.cameraEnabled
                      ? 'Camera on'
                      : 'Camera off'
                }
              >
                <button
                  type="button"
                  onClick={onToggleCamera}
                  disabled={!state.cameraAllowed}
                  aria-pressed={state.cameraEnabled}
                  aria-label={
                    !state.cameraAllowed
                      ? 'Camera off, the host turned cameras off'
                      : state.cameraEnabled
                        ? 'Turn camera off'
                        : 'Turn camera on'
                  }
                  aria-describedby="tip-cam"
                  className={`${state.cameraEnabled ? 'ctl-glass-on' : 'ctl-glass'} ${CTL} disabled:cursor-not-allowed disabled:opacity-50`}
                >
                  <CameraIcon off={!state.cameraEnabled} />
                </button>
              </Tooltip>
              <Tooltip id="tip-share" label={state.sharing ? 'Sharing' : 'Share'}>
                <button
                  type="button"
                  onClick={state.sharing ? onStopShare : () => setPicking(true)}
                  aria-pressed={state.sharing}
                  aria-label={state.sharing ? 'Stop sharing' : 'Share screen'}
                  aria-describedby="tip-share"
                  className={`${state.sharing ? 'ctl-glass-on' : 'ctl-glass'} ${CTL}`}
                >
                  <ScreenIcon off={state.sharing} />
                </button>
              </Tooltip>
              <Tooltip id="tip-sound" label={soundMuted ? 'Sound off' : 'Sound on'}>
                <button
                  type="button"
                  onClick={() => setSoundMuted((current) => !current)}
                  aria-pressed={!soundMuted}
                  aria-label={soundMuted ? 'Unmute call sound' : 'Mute call sound'}
                  aria-describedby="tip-sound"
                  className={`${soundMuted ? 'ctl-glass' : 'ctl-glass-on'} ${CTL}`}
                >
                  <SpeakerIcon off={soundMuted} />
                </button>
              </Tooltip>
              {quality && (
                <Tooltip id="tip-quality" label="Video quality: send and view">
                  <button
                    type="button"
                    onClick={() => setQualityOpen(true)}
                    aria-haspopup="dialog"
                    aria-label="Video quality"
                    aria-describedby="tip-quality"
                    className={`ctl-glass ${CTL}`}
                  >
                    <SlidersIcon />
                  </button>
                </Tooltip>
              )}
            </div>
            <span aria-hidden className="h-8 w-px bg-line short:h-6" />
            <Tooltip id="tip-leave" label="Leave">
              <button
                type="button"
                onClick={onLeave}
                aria-label="Leave"
                aria-describedby="tip-leave"
                className={`ctl-glass ctl-end ${CTL}`}
              >
                <PhoneDownIcon />
              </button>
            </Tooltip>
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
        {qualityOpen && quality && (
          <QualityDialog
            quality={quality}
            sharing={state.sharing}
            cameraOn={state.cameraEnabled}
            onClose={() => setQualityOpen(false)}
          />
        )}
      </section>
    </QualityContext.Provider>
  );
}
