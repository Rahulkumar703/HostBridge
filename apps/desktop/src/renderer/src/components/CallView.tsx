import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useStableCallback } from '../hooks/useStableCallback';
import {
  buildJoinLink,
  formatRoomCode,
  type CaptionRow,
  type ScreenshotStatus,
} from '@hostbridge/shared';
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
} from '../realtime/appSounds';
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
import { BrowserPane, type BrowserPaneProps } from './BrowserPane';
import { Captions } from './Captions';
import { ProblemRow } from './ProblemRow';
import { useCaptionRows, useCompactWindow, type CaptionsSource } from '../hooks/useCaptionRows';
import { describeFailure } from '@hostbridge/shared';
import type { CallQuality } from '../realtime/callQuality';
import type { DevicesApi } from './settings/SoundPage';
import { QualityContext } from './tileQuality';
import { LensFilter } from './ui/LensFilter';
import { CallSidebar, type SidebarTab } from './CallSidebar';
import type { ChatSource } from './chatSource';
import { FitCell } from './FitCell';
import { canPinMore, isStaged, stageColumns } from './layout';
import { useIdle } from './useIdle';
import { useAutoHideBar } from '../hooks/useAutoHideBar';
import { RemoteAudio, ShareAudio, ShareTile, VideoTile } from './VideoTile';

const SCREENSHOT_NOTES: Record<ScreenshotStatus, string> = {
  sending: 'Sending a screenshot to ChatGPT…',
  sent: 'Screenshot sent to ChatGPT',
  added: 'The screenshot is in the message box. Press send in ChatGPT.',
  'no-chat': 'Open ChatGPT in the browser first',
  failed: 'Could not send the screenshot. Try again.',
};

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
  onFullWindowChange?(full: boolean, exitBrowserFull?: () => void): void;
  /** Set in browser mode (ADR-0033): the browser takes the place of the video tiles. */
  browser?: BrowserPaneProps;
  /** How sending a screenshot to ChatGPT goes: a short note where the captions are. */
  screenshot?: ScreenshotStatus | null;
  /** Set while subtitles are on: they show as captions over the picture or the website. */
  captions?: CaptionsSource & {
    /** Set while subtitles show in a window of their own: gets the rows instead of this view. */
    sendOut?(rows: CaptionRow[]): void;
    /** Move them to a window of their own. */
    onDetach?(): void;
    position: number | null;
    onMove(position: number): void;
    onOpenSettings(): void;
  };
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
  /** Microphones, speakers and cameras, for the call options. */
  devices: DevicesApi;
  onOpenSettings(): void;
  /** Video quality choices (ADR-0031). Absent: not in the call options, no per-tile menu. */
  quality?: CallQuality;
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

const CallOptions = lazy(() =>
  import('./CallOptions').then((module) => ({ default: module.CallOptions })),
);

/** Call bar buttons are icon-only circles; the words live in a hover/focus tooltip and aria-label. */
const CTL = 'short:h-10 short:w-10';

const isChatGpt = (url: string) => url.startsWith('https://chatgpt.com/');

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
  captions,
  screenshot,
  owner,
  onToggleMicrophone,
  onToggleCamera,
  onStartShare,
  onStopShare,
  onWatch,
  onUnwatch,
  onLeave,
  devices,
  onOpenSettings,
  quality,
  browser,
}: CallViewProps) {
  const [optionsOpen, setOptionsOpen] = useState(false);
  const remote = state.participants.filter((participant) => !participant.isLocal);
  // Only the list of people with subtitles on: a chat message does not re-render the call.
  const subtitleIds = useSyncExternalStore(chat.subscribe, () => chat.getSnapshot().subtitlesOn);
  const [picking, setPicking] = useState(false);
  /** What fills the whole window: `cam:<id>`, `share:<id>` or `browser`. */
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

  // Full window and lock are two things: locking never changes what fills the window. But a full
  // window ends when its person or screen is gone.
  const maxGone =
    maxKey !== null &&
    maxKey !== 'browser' &&
    !state.participants.some(
      ({ id, shareTrack }) => maxKey === `cam:${id}` || (maxKey === `share:${id}` && shareTrack),
    );
  useEffect(() => {
    if (maxGone) setMaxKey(null);
  }, [maxGone]);

  /** The website asked for full screen (a video): no address bar, no call chrome. */
  const siteFull = browser?.state.fullScreen ?? false;
  const exitFull = useStableCallback(() => {
    setMaxKey(null);
    if (siteFull) browser?.command('exitFullScreen');
  });
  useEffect(() => {
    // Locked: Escape unlocks first (the app does that), and the next one leaves the full window.
    if ((!maxKey && !siteFull) || locked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') exitFull();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maxKey, siteFull, locked, exitFull]);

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
  const inBrowser = browser !== undefined;
  // In browser mode nothing hides when idle: mouse moves over the website never reach the page.
  const active = awake || inBrowser;
  // A full-window tile never stays over the browser, or comes back after it.
  useEffect(() => setMaxKey(null), [inBrowser]);
  // Locked (or a website's own full screen): the control bar and code pill are hidden with
  // display:none (so they are unreachable by keyboard), plus the sidebar, notices and every tile
  // button. A full window only covers the rest: its controls still come on hover.
  const chromeHidden = locked || siteFull;
  const tileFull = maxKey !== null || siteFull;
  const browserFull = inBrowser && (maxKey === 'browser' || siteFull);
  // Over a full-window website the call buttons come when the mouse reaches its bottom edge.
  const [barHeld, setBarHeld] = useState(false);
  const pointer = browser?.state.pointer ?? null;
  const barCalled = useAutoHideBar(
    '',
    browserFull && !chromeHidden ? pointer : null,
    barHeld && browserFull && !chromeHidden,
    'bottom',
  );
  const barHidden = chromeHidden || (browserFull && !barCalled);
  // The mouse is on the website again: the page may not have seen it leave the buttons.
  useEffect(() => {
    if (pointer !== null || !browserFull) setBarHeld(false);
  }, [browser?.state, pointer, browserFull]);
  useEffect(() => {
    onFullWindowChange?.(tileFull, browserFull ? exitFull : undefined);
    return () => onFullWindowChange?.(false);
  }, [tileFull, browserFull, exitFull, onFullWindowChange]);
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
      // Already watched but behind the browser: show it, do not stop watching.
      if (browser) {
        browser.onClose?.();
        return;
      }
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

  /** A person who fills the window while their own tile is not on the page (locked, chat open). */
  const fullPerson = state.participants.find(({ id }) => maxKey === `cam:${id}`);
  const fullPersonDrawn =
    fullPerson !== undefined &&
    ((!inBrowser && (!staged || pinnedIds.includes(fullPerson.id))) ||
      (participantsOpen && !locked && sidebarTab === 'people'));
  const fullTile = fullPerson && !fullPersonDrawn && (
    <VideoTile
      participant={fullPerson}
      maximized
      onToggleMaximize={toggleCam}
      hideLabel={locked}
      subtitlesOn={subtitleIds.includes(fullPerson.id)}
    />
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
        roomCode={codePill(
          'w-full justify-between gap-1.5 px-3 whitespace-nowrap [&_.font-mono]:tracking-wide',
        )}
        // Built only while the people tab shows, so no tile decodes video behind the chat.
        people={
          sidebarTab === 'people'
            ? state.participants
                .filter((participant) => inBrowser || !pinnedIds.includes(participant.id))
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
                    pinned={pinnedIds.includes(participant.id)}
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
  const rowPad =
    active && !chromeHidden && !inBrowser && !tileFull ? 'pb-24 short:pb-[4.5rem]' : '';
  // The room code floats in the control bar's row (bottom right). On a narrow window the bar moves
  // left to leave it room, so they never overlap and the code stays in the same row.
  const codeFloating = !inBrowser && !participantsOpen && !chromeHidden && !tileFull;
  // In browser mode nothing may float over the website: the code sits in the call bar's row.
  const barCode = inBrowser && !participantsOpen && !chromeHidden && !tileFull;
  /** Native tooltips are drawn above the website; the app's own tooltips would be under it. */
  const nativeTitle = (text: string) => (inBrowser ? text : undefined);

  const statusPill = (position: string) =>
    state.status !== 'connected' && (
      <p
        role="status"
        className={`pill-glass ${position} ${state.status === 'reconnecting' ? 'border-warn text-warn' : 'text-muted'}`}
      >
        {describeStatus(state.status)}
      </p>
    );
  const noticePill = (position: string) =>
    notice &&
    !locked && (
      <p aria-live="polite" className={`glass rounded-full px-3.5 py-1.5 text-sm ${position}`}>
        {notice}
      </p>
    );
  const caption = useCaptionRows(captions);
  const sendOut = captions?.sendOut;
  const outRows = JSON.stringify(sendOut ? caption.rows : []);
  useEffect(() => sendOut?.(JSON.parse(outRows) as CaptionRow[]), [sendOut, outRows]);
  useEffect(() => () => sendOut?.([]), [sendOut]);
  const hereRows = sendOut ? [] : caption.rows;
  const compactWindow = useCompactWindow();
  const screenshotNote = screenshot ? SCREENSHOT_NOTES[screenshot] : null;
  const captionsOver = (extra: { full?: boolean; mirror?: boolean; raised?: boolean } = {}) =>
    (captions || screenshotNote) && (
      <Captions
        rows={
          screenshotNote
            ? [...hereRows.slice(-2), { name: '', tone: 0, text: screenshotNote }]
            : hereRows
        }
        compact={compactWindow}
        position={captions?.position ?? null}
        onMove={captions?.onMove ?? (() => undefined)}
        {...(captions?.onDetach && !sendOut && !locked ? { onDetach: captions.onDetach } : {})}
        {...(browser?.setCaptions ? { setCaptions: browser.setCaptions } : {})}
        {...(browser?.onCaptionDrag ? { onCaptionDrag: browser.onCaptionDrag } : {})}
        {...extra}
      />
    );
  // Captions show no errors, so a failure gets its own row.
  const captionProblem =
    captions?.status.state === 'error'
      ? describeFailure({ kind: captions.status.kind ?? 'subtitle-stopped' })
      : null;
  const problemRow = captions && captionProblem && (
    <ProblemRow
      message={captionProblem.message}
      {...(captionProblem.action === 'settings'
        ? { actionLabel: 'Open caption settings', onAction: captions.onOpenSettings }
        : {})}
    />
  );
  const onChatGpt = browser ? !browser.state.home && isChatGpt(browser.state.url) : false;
  const browserRow = browser && (
    <div data-testid="video-row" className="relative flex min-h-0 flex-1 items-stretch gap-3">
      <BrowserPane
        {...browser}
        subtitlesOn={captions !== undefined}
        hidden={maxKey !== null && maxKey !== 'browser'}
        locked={locked}
        full={browserFull}
        {...(locked ? {} : { onToggleFull: siteFull ? exitFull : () => toggleMax('browser') })}
        {...(captions || screenshotNote
          ? { captions: (mirror: boolean) => captionsOver({ mirror, raised: onChatGpt }) }
          : {})}
        notice={
          (state.status !== 'connected' || (notice && !locked) || problemRow) && (
            <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
              {statusPill('')}
              {noticePill('min-w-0 truncate')}
              {problemRow}
            </div>
          )
        }
      />
      {/* Behind a full-window browser nothing is drawn, so no video is decoded there. */}
      {!browserFull && sidebar}
    </div>
  );
  return (
    <QualityContext.Provider value={quality ?? null}>
      <section
        aria-label="Call"
        onPointerMove={wake}
        onPointerDown={wake}
        onKeyDown={wake}
        className={`flex min-h-0 flex-1 flex-col ${browserFull ? 'fixed inset-x-0 top-(--title-bar) bottom-0 z-30 bg-bg' : 'relative'}`}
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
        {state.status === 'reconnecting' && !inBrowser && (
          // Blurs the whole call while this PC has no connection (the pill below says why).
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 z-30 grid place-items-center bg-scrim/60"
          >
            <span className="pill-glass border-warn text-warn">Connecting…</span>
          </div>
        )}
        {!inBrowser && statusPill('absolute top-1 right-1 z-40')}
        <p aria-live="polite" data-testid="screenshot-announcer" className="sr-only">
          {screenshotNote}
        </p>
        {captions && (
          <p aria-live="polite" data-testid="caption-announcer" className="sr-only">
            {caption.announce}
          </p>
        )}
        {!inBrowser && problemRow && (
          <div
            className={`mb-2 shrink-0 ${maxKey ? 'fixed inset-x-2 top-[calc(var(--title-bar)+0.5rem)] z-40' : ''}`}
          >
            {problemRow}
          </div>
        )}

        {!inBrowser &&
          noticePill(
            'pointer-events-none absolute top-2 left-1/2 z-30 -translate-x-1/2 animate-rise',
          )}

        {!inBrowser && !locked && remote.length === 0 && (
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

        {browserRow ? (
          browserRow
        ) : staged ? (
          // Pinned stage on the left; people live in a collapsible sidebar on the right.
          <div
            data-testid="video-row"
            className={`relative flex min-h-0 flex-1 items-stretch gap-3 ${rowPad}`}
          >
            <div
              aria-label={
                watched.length === 0 && pinnedList.length > 0 ? 'Pinned person' : 'Pinned screen'
              }
              className={`relative grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${stageColumns(stageCount || 1)}`}
            >
              {captionsOver({ full: tileFull, raised: tileFull && active && !locked })}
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
            className={`relative flex min-h-0 flex-1 items-stretch gap-3 ${rowPad}`}
          >
            <div
              className={`relative grid min-h-0 min-w-0 flex-1 auto-rows-fr gap-3 ${columns(count)}`}
            >
              {captionsOver({ full: tileFull, raised: tileFull && active && !locked })}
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
        {remote.map((participant) => (
          <RemoteAudio key={participant.id} participant={participant} muted={soundMuted} />
        ))}

        {inBrowser &&
          watched.map((participant) => (
            <ShareAudio key={participant.id} participant={participant} muted={soundMuted} />
          ))}

        {fullTile}
        <LensFilter />
        {/* Floating control bar: shows on movement, hides when idle, takes no space of its own.
          The icons show their own state (gold = on, slashed = off). Keyboard focus keeps it open. */}
        <div
          data-testid="control-bar"
          hidden={barHidden}
          onMouseEnter={() => setBarHeld(true)}
          onMouseLeave={() => setBarHeld(false)}
          className={`pointer-events-none z-40 justify-center transition-opacity duration-300 focus-within:opacity-100 ${barHidden ? 'hidden' : 'flex'} ${inBrowser ? `relative shrink-0 pt-1 ${browserFull ? 'pb-1' : ''}` : `${tileFull ? 'fixed' : 'absolute'} inset-x-0 bottom-2`} ${codeFloating || barCode ? 'max-[1000px]:pr-44' : ''} ${active ? 'opacity-100' : 'opacity-0'}`}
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
                  title={nativeTitle(state.micEnabled ? 'Mic on' : 'Mic off')}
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
                  title={nativeTitle(state.cameraEnabled ? 'Camera on' : 'Camera off')}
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
                  title={nativeTitle(state.sharing ? 'Stop sharing' : 'Share screen')}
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
                  title={nativeTitle(soundMuted ? 'Sound off' : 'Sound on')}
                  className={`${soundMuted ? 'ctl-glass' : 'ctl-glass-on'} ${CTL}`}
                >
                  <SpeakerIcon off={soundMuted} />
                </button>
              </Tooltip>
              <Tooltip id="tip-options" label="Options">
                <button
                  type="button"
                  onClick={() => setOptionsOpen(true)}
                  aria-haspopup="dialog"
                  aria-label="Call options"
                  aria-describedby="tip-options"
                  title={nativeTitle('Call options')}
                  className={`ctl-glass ${CTL}`}
                >
                  <SlidersIcon />
                </button>
              </Tooltip>
            </div>
            <span aria-hidden className="h-8 w-px bg-line short:h-6" />
            <Tooltip id="tip-leave" label="Leave">
              <button
                type="button"
                onClick={onLeave}
                aria-label="Leave"
                aria-describedby="tip-leave"
                title={nativeTitle('Leave')}
                className={`ctl-glass ctl-end ${CTL}`}
              >
                <PhoneDownIcon />
              </button>
            </Tooltip>
          </div>
          {barCode && (
            <div className="pointer-events-auto absolute right-1 bottom-2">{codePill('')}</div>
          )}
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
        {optionsOpen && (
          <Suspense fallback={null}>
            <CallOptions
              devices={devices}
              selected={state.selectedDevices}
              {...(quality ? { quality } : {})}
              sharing={state.sharing}
              cameraOn={state.cameraEnabled}
              onOpenSettings={() => {
                setOptionsOpen(false);
                onOpenSettings();
              }}
              onClose={() => setOptionsOpen(false)}
            />
          </Suspense>
        )}
      </section>
    </QualityContext.Provider>
  );
}
