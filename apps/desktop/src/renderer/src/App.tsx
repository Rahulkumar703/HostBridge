import { HomeSkeleton } from './components/HomeSkeleton';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { COMPUTER_SOURCE_ID, useSubtitleFeeder } from './hooks/useSubtitleFeeder';
import { useBridgeAdapter, useSubtitles } from './hooks/useSubtitles';
import { SubtitleSenderContext } from './messaging/SubtitleSenderContext';
import type { SubtitleSender } from './messaging/subtitleSender';
import { navigateQuestion } from './subtitles/questionUnits';
import { SUBTITLES_JUMP_LATEST, SubtitleBar, SubtitleToggle } from './components/SubtitleControls';
import { bridgeAnswers, useAnswers } from './hooks/useAnswers';
import { useComputerSound } from './hooks/useComputerSound';
import { SUBTITLE_PREFS_CHANGED, useSubtitlePrefs } from './hooks/useSubtitlePrefs';
import { useHistoryRecorder } from './hooks/useHistoryRecorder';
import { sourceKind, sourceParticipantId } from './subtitles/types';
import {
  acceleratorFromKeyEvent,
  type Conversation,
  type DmCallMedia,
  formatAccelerator,
  DEFAULT_KEYMAP,
  DEFAULT_KEY_ENABLED,
  buildJoinLink,
  plainRoomCode,
  normalizeAccelerator,
  type AppConfig,
  type AppInfo,
  type KeyEnabled,
  type Keymap,
  type KeymapAction,
} from '@hostbridge/shared';
import type { RoomsApi } from './api/roomsClient';
import { describeStartError } from './api/startErrors';
import type { AuthSessionApi } from './auth/authSession';
import { AuthForm } from './components/AuthForm';
import { MessagingHome } from './components/messaging/MessagingHome';
import type { DmState, DmStoreApi } from './messaging/dmStore';
import { directCallCodes } from './messaging/directCall';
import { HistoryCodeContext } from './hooks/historyCodeContext';
import { setDirectCallCodes } from './components/historyCleanup';
import { useIncomingCall } from './hooks/useIncomingCall';
import { useAlerts } from './messaging/alertPrefs';
import { IncomingCallPrompt } from './components/messaging/IncomingCallPrompt';
import { StoredChatBridge } from './components/StoredChatBridge';
import { useWindowShown } from './hooks/useWindowShown';
import { CallView } from './components/CallView';
import { ChatToggle, type SidebarTab } from './components/CallSidebar';
import { MeetingTimer } from './components/MeetingTimer';
import { TitleBar } from './components/TitleBar';
import { JoinForm } from './components/JoinForm';
import {
  BackIcon,
  CameraIcon,
  GearIcon,
  LockIcon,
  LogoMark,
  MicIcon,
  ScreenIcon,
  ShieldIcon,
  SlidersIcon,
  UsersIcon,
  LogInIcon,
  VideoPlusIcon,
} from './components/Icons';
import { dropGone, isStaged, togglePin } from './components/layout';
import { useUpdateStatus } from './components/useUpdateStatus';
import type { SettingsOpenTab } from './components/SettingsDialog';
import { describeError } from './realtime/errorMessages';
import { useAutoHideError } from './hooks/useAutoHideError';
import type { CallSessionApi } from './realtime/callSession';
import type { DeviceKind, VideoResolution } from './realtime/types';

// Settings is not on the first screen, so its code loads when it is first opened.
const SettingsDialog = lazy(() =>
  import('./components/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
);

const NO_SUBSCRIBE = () => () => undefined;
const EMPTY_DM: Pick<DmState, 'conversations' | 'messages'> = { conversations: [], messages: {} };
const getEmptyDm = () => EMPTY_DM;

const alertClass = 'mt-6 max-w-xl alert-glass p-4 text-sm';

interface AppProps {
  session: CallSessionApi;
  auth: AuthSessionApi;
  rooms: RoomsApi;
  /** Direct messages. Without it the signed-in home is the plain rooms screen. */
  dm?: DmStoreApi;
  /** Sends subtitles into the room chat (ADR-0030). Offered to signed-in people only. */
  subtitleSender?: SubtitleSender;
}

export default function App({ session, auth, rooms, dm, subtitleSender }: AppProps) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const shownError = useAutoHideError(state);
  const account = useSyncExternalStore(auth.subscribe, auth.getState);
  const senderForUser =
    account.status === 'signedIn' && account.user ? (subtitleSender ?? null) : null;
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  /** The room code from a hostbridge:// link, handed to the join form (D-10). */
  const [linkedCode, setLinkedCode] = useState<{ code: string } | null>(null);
  /** The code of a room this person created and is in, which shows the owner controls. */
  const [ownedCode, setOwnedCode] = useState<string | null>(null);
  /** Rooms this person started from a direct chat in this session (known before the server data). */
  const [startedDirect, setStartedDirect] = useState<readonly string[]>([]);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  /** Sign in and sign up live on their own screen, opened from the join screen. */
  const [showAuth, setShowAuth] = useState(false);
  const devices = useMemo(
    () => ({
      list: () => session.listDevices(),
      set: (kind: DeviceKind, id: string) => void session.setDevice(kind, id),
      setResolution: (resolution: VideoResolution) => void session.setVideoResolution(resolution),
    }),
    [session],
  );
  /** The participants sidebar: null follows the layout (open while something is pinned or shared). */
  const [sidebarChoice, setSidebarChoice] = useState<boolean | null>(null);
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('people');
  /** People pinned to the main area (at most MAX_PINNED, with watched screens). */
  const [pinnedIds, setPinnedIds] = useState<readonly string[]>([]);
  const [locked, setLocked] = useState(false);
  // Escape is a safe way out of the locked view (the call buttons are hidden while it is on).
  useEffect(() => {
    if (!locked) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setLocked(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked]);
  const [keymap, setKeymap] = useState<Keymap>({ ...DEFAULT_KEYMAP });
  const [keyEnabled, setKeyEnabled] = useState<KeyEnabled>({ ...DEFAULT_KEY_ENABLED });
  const refreshKeyEnabled = useCallback(() => {
    window.hostbridge
      .getKeyEnabled()
      .then(setKeyEnabled)
      .catch(() => undefined);
  }, []);
  const [updateStatus] = useUpdateStatus();
  const updateReady = updateStatus.state === 'available' || updateStatus.state === 'downloaded';
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The subtitle preferences are saved as they are changed in Settings. However the dialog closes
  // (Close, Esc, click-through, joining a room), the call re-reads them, so a switch turned off
  // there never stays on in the call.
  const settingsWasOpen = useRef(false);
  useEffect(() => {
    if (settingsOpen) settingsWasOpen.current = true;
    else if (settingsWasOpen.current) {
      settingsWasOpen.current = false;
      window.dispatchEvent(new Event(SUBTITLE_PREFS_CHANGED));
    }
  }, [settingsOpen]);
  const [settingsTab, setSettingsTab] = useState<SettingsOpenTab>('audio');
  const [roomLimit, setRoomLimit] = useState(false);
  /** Turning click-through on was refused (its key is not available, or the window is hidden). */
  const [clickThroughRefused, setClickThroughRefused] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.hostbridge
      .getConfig()
      .then((result) => {
        if (!cancelled) setConfig(result);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    window.hostbridge
      .getAppInfo()
      .then((result) => {
        if (!cancelled) setInfo(result);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    window.hostbridge
      .getKeymap()
      .then((result) => {
        if (!cancelled) setKeymap(result);
      })
      .catch(() => undefined); // the defaults stay
    refreshKeyEnabled();
    void auth.restore();
    return () => {
      cancelled = true;
    };
  }, [auth, refreshKeyEnabled]);

  // The hide-from-capture key (or Settings) changed the state: the indicator follows.
  useEffect(
    () =>
      window.hostbridge.onWindowState((windowState) =>
        setInfo((current) =>
          current ? { ...current, contentProtection: windowState.captureHidden } : current,
        ),
      ),
    [],
  );

  const inCall = state.status === 'connected' || state.status === 'reconnecting';
  /** A tile fills the window: the header is covered, so the same pill shows the live states. */
  const [tileFull, setTileFull] = useState(false);
  const showPill =
    inCall &&
    (tileFull || locked) &&
    (state.micEnabled || state.cameraEnabled || state.sharing || info !== null);
  const connecting = state.status === 'connecting';
  const windowShown = useWindowShown();
  const signedInId = account.status === 'signedIn' ? (account.user?.id ?? null) : null;
  // Messages are fetched only for a signed-in person, and only while the window is shown.
  useEffect(() => {
    if (!dm || !signedInId) return;
    dm.start(signedInId);
    return () => dm.stop();
  }, [dm, signedInId]);
  useEffect(() => dm?.setVisible(windowShown), [dm, windowShown]);
  useEffect(() => dm?.setInCall(inCall || connecting), [dm, inCall, connecting]);
  // Call alerts are opt-in and off by default (ADR-0029): no popup, no extra polling, no notification.
  const alerts = useAlerts();
  useEffect(
    () => dm?.setAlerts({ ring: alerts.popup, hidden: alerts.popup && alerts.hiddenCheck }),
    [dm, alerts.popup, alerts.hiddenCheck],
  );
  const incoming = useIncomingCall({ dm: dm ?? null, myId: signedInId, windowShown, alerts });
  const staged = isStaged(state, pinnedIds);
  const participantsOpen = sidebarChoice ?? staged;
  // The room's host: created here or opened from My rooms (ownedCode), or any signed-in owner who
  // joined by typing the code: the room data names its owner (the server enforces every host action).
  const roomOwner = useSyncExternalStore(
    session.chat.subscribe,
    session.chat.getSnapshot,
  ).ownerIdentity;
  const hostCode: string | null =
    roomCode && account.user
      ? ownedCode === roomCode || roomOwner === `user:${account.user.id}`
        ? roomCode
        : null
      : null;
  /** Only the room host has the Admin tab; for anyone else the sidebar falls back to People. */
  const isHost = hostCode !== null;
  const shownTab: SidebarTab = sidebarTab === 'admin' && !isHost ? 'people' : sidebarTab;

  // Subtitles: names come only from the call's participant list, never from the engine's data.
  const subtitleAdapter = useBridgeAdapter();
  const participantsRef = useRef(state.participants);
  participantsRef.current = state.participants;
  const subtitleNameOf = useCallback((sourceId: string) => {
    if (sourceKind(sourceId) === 'ai') return 'AI';
    // Your own computer sound is yours: it carries your name (the screen icon shows what it is).
    const person =
      sourceId === COMPUTER_SOURCE_ID
        ? participantsRef.current.find((p) => p.isLocal)
        : participantsRef.current.find((p) => p.id === sourceParticipantId(sourceId));
    return person?.name ?? 'Guest';
  }, []);
  const subtitlePrefs = useSubtitlePrefs();
  const localId = state.participants.find((p) => p.isLocal)?.id;
  const isOwnVoice = useCallback(
    (sourceId: string) =>
      sourceKind(sourceId) === 'mic' && sourceParticipantId(sourceId) === localId,
    [localId],
  );
  const subtitles = useSubtitles({
    adapter: subtitleAdapter,
    copyText: (text) => window.hostbridge.copySubtitleText(text),
    nameOf: subtitleNameOf,
    inCall,
    autoCopyLines: subtitlePrefs.autoCopyLines,
  });
  const sharingSound = state.participants.some((p) => p.isLocal && p.ownShareAudioTrack);
  const computerSound = useComputerSound(
    subtitles.enabled &&
      subtitles.status.state === 'on' &&
      subtitlePrefs.subtitleMySound &&
      subtitles.shareSound &&
      !sharingSound,
  );
  const feederInput = useMemo(
    () => ({
      participants: state.participants,
      shareSound: subtitles.shareSound,
      voices: subtitles.voices,
      others: subtitlePrefs.subtitleOthers,
      myVoice: subtitlePrefs.subtitleMyVoice,
      mySound: subtitlePrefs.subtitleMySound,
      computerSound: computerSound.track,
      lines: subtitles.lines,
    }),
    [
      state.participants,
      subtitles.shareSound,
      subtitles.voices,
      subtitlePrefs.subtitleOthers,
      subtitlePrefs.subtitleMyVoice,
      subtitlePrefs.subtitleMySound,
      computerSound.track,
      subtitles.lines,
    ],
  );
  useSubtitleFeeder(
    subtitles.enabled && subtitles.status.state === 'on',
    feederInput,
    subtitles.isIdle,
    subtitles.pushPcm,
  );
  // Answers: read and listened to only while subtitles are on; main stops them with subtitles.
  const [answersApi] = useState(bridgeAnswers);
  // Answers are longer than the 64-character room-code copy channel allows; use the subtitle one.
  const copyAnswer = useCallback((text: string) => window.hostbridge.copySubtitleText(text), []);
  const linesRef = useRef(subtitles.lines);
  linesRef.current = subtitles.lines;
  const newestLineId = useCallback(() => linesRef.current.at(-1)?.id ?? null, []);
  const answers = useAnswers({
    api: answersApi,
    subtitlesOn: subtitles.enabled,
    inCall,
    newestLineId,
  });
  const copyAnswerText = useCallback(
    (text: string) =>
      copyAnswer(text).then(
        () => true,
        () => false,
      ),
    [copyAnswer],
  );
  // Room history: for a room you own or one you started/joined from a direct call (ADR-0021,
  // amended 2026-12-21), only when saving is on. Typed-code joins of someone else's room stay out.
  const dmSnapshot = useSyncExternalStore(
    dm ? dm.subscribe : NO_SUBSCRIBE,
    dm ? dm.getState : getEmptyDm,
  );
  const directCodes = useMemo(
    () => [...new Set([...directCallCodes(dmSnapshot), ...startedDirect])],
    [dmSnapshot, startedDirect],
  );
  useEffect(() => setDirectCallCodes(directCodes), [directCodes]);
  const historyCode: string | null =
    hostCode ??
    (roomCode && account.user && directCodes.includes(plainRoomCode(roomCode)) ? roomCode : null);
  const recordHistory = inCall && historyCode !== null && subtitlePrefs.saveHistory;
  useHistoryRecorder({
    api: window.hostbridge?.history ?? null,
    record: recordHistory && subtitles.enabled,
    code: historyCode,
    lines: subtitles.lines,
    answers: answers.answers,
    nameOf: subtitleNameOf,
    isOwnVoice,
    saveOwnVoice: subtitlePrefs.subtitleMyVoice,
  });
  // Tell the others (a tiny notice over the chat data channel) while your subtitles are on,
  // whether AI answers are on too, and whether you save them as history.
  const subtitlesEnabled = subtitles.enabled;
  const answersEnabled = answers.enabled;
  useEffect(() => {
    session.chat.setSubtitlesOn(
      inCall && subtitlesEnabled,
      inCall && answersEnabled,
      recordHistory,
    );
  }, [session, inCall, subtitlesEnabled, answersEnabled, recordHistory]);
  /** An icon opens the sidebar on its tab, or closes it when that tab is already showing. */
  function toggleSidebarTab(tab: SidebarTab) {
    if (participantsOpen && shownTab === tab) {
      setSidebarChoice(false);
    } else {
      setSidebarTab(tab);
      setSidebarChoice(true);
    }
  }

  // A hostbridge://join/<code> link only fills in the join screen. It never joins by itself (D-10).
  useEffect(() => {
    if (inCall || connecting) return;
    const fillIn = (code: string) => {
      setLinkedCode({ code });
      setShowAuth(false);
      setHomeError(null);
    };
    let cancelled = false;
    window.hostbridge
      .takePendingJoinCode()
      .then((code) => {
        if (!cancelled && code) fillIn(code);
      })
      .catch(() => undefined);
    const unsubscribe = window.hostbridge.onJoinLink(fillIn);
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [inCall, connecting]);

  // A shortcut changed the window opacity: the Settings slider follows.
  useEffect(
    () =>
      window.hostbridge.onOpacityChange((opacity) =>
        setInfo((current) => (current ? { ...current, opacity } : current)),
      ),
    [],
  );

  // Click-through changed (key, Settings or a second start): the title bar indicator and Settings follow.
  useEffect(
    () =>
      window.hostbridge.onClickThroughChange((on) =>
        setInfo((current) => (current ? { ...current, clickThrough: on } : current)),
      ),
    [],
  );

  // Closing or reloading the window must always release camera and microphone.
  useEffect(() => {
    const leave = () => void session.leave();
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [session]);

  // A pin ends with the call, or when that person leaves.
  useEffect(() => {
    if (!inCall) {
      setPinnedIds([]);
      setSidebarChoice(null);
      setSidebarTab('people');
    } else {
      setPinnedIds((current) => dropGone(current, state.participants));
    }
  }, [inCall, state.participants]);

  // The answer shortcut: answers the newest finished line from others (not your own voice, not an
  // AI line) and shows it. It does nothing while an answer is still being written or answers are off.
  const answerLatestRef = useRef<() => void>(() => undefined);
  answerLatestRef.current = () => {
    if (!answers.enabled || answers.busy) return;
    const line = [...linesRef.current]
      .reverse()
      .find(
        (item) =>
          item.final &&
          item.seq !== undefined &&
          item.text.trim() !== '' &&
          sourceKind(item.sourceId) !== 'ai' &&
          (subtitlePrefs.subtitleMyVoice ||
            subtitlePrefs.subtitleMySound ||
            !isOwnVoice(item.sourceId)),
      );
    if (!line) return;
    answers.answerThis(`${line.sourceId}:${String(line.seq)}`);
    window.dispatchEvent(new Event(SUBTITLES_JUMP_LATEST));
  };

  // The subtitles shortcut does the same as the header button (and the drawer's Stop button).
  const toggleSubtitlesRef = useRef<() => void>(() => undefined);
  toggleSubtitlesRef.current = () => {
    if (!subtitles.available) return;
    subtitles.setEnabled(!subtitles.enabled);
  };

  // In-app shortcuts (microphone, camera, lock, answer the newest line). The hide/show key is global and lives in main.
  useEffect(() => {
    if (!inCall || settingsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      const pressed = acceleratorFromKeyEvent(event);
      if (!pressed) return;
      const match = (action: KeymapAction) =>
        keyEnabled[action] &&
        normalizeAccelerator(pressed) === normalizeAccelerator(keymap[action]);
      if (match('toggleMicrophone')) void session.toggleMicrophone();
      else if (match('toggleCamera')) void session.toggleCamera();
      else if (match('toggleLock')) setLocked((current) => !current);
      else if (match('answerLatest')) answerLatestRef.current();
      else if (match('toggleSubtitles')) toggleSubtitlesRef.current();
      else if (match('previousQuestion')) navigateQuestion('previous');
      else if (match('nextQuestion')) navigateQuestion('next');
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inCall, settingsOpen, keymap, keyEnabled, session]);

  // Owner controls belong to a call; they go away when the call ends for any reason.
  useEffect(() => {
    if (!inCall && !connecting) {
      setOwnedCode(null);
      setLocked(false);
    }
  }, [inCall, connecting]);

  async function joinRoom(code: string, guestName: string, startCamera = true) {
    if (!config) return;
    setHomeError(null);
    setRoomCode(code);
    let accessToken: string | undefined;
    if (account.status === 'signedIn') {
      accessToken = (await auth.getAccessToken()) ?? undefined;
      if (!accessToken) return; // the sign-in ended; the screen switches to sign in
    }
    void session.join({
      apiUrl: config.apiUrl,
      livekitUrl: config.livekitUrl,
      code,
      displayName: account.user?.displayName ?? guestName,
      ...(accessToken ? { accessToken, getAccessToken: auth.getAccessToken } : {}),
      ...(startCamera ? {} : { startCamera: false }),
    });
  }

  /** Starts a call from a conversation: the server makes the room and the invitation message. */
  async function callFromConversation(conversation: Conversation, media: DmCallMedia) {
    if (!dm || inCall || connecting) return;
    setHomeError(null);
    setRoomLimit(false);
    try {
      const code = await dm.startCall(conversation.id, media);
      const plain = plainRoomCode(code);
      setStartedDirect((list) => (list.includes(plain) ? list : [...list, plain]));
      await joinRoom(code, '', media === 'video');
    } catch (error) {
      const failure = describeStartError(error);
      setHomeError(failure.message);
      setRoomLimit(failure.action === 'manage_rooms');
    }
  }

  /** Sends a short chat text to the person who is calling (existing DM send path). */
  function sendToCaller(call: { conversationId: string }, text: string) {
    const conversation = dm?.getState().conversations.find((c) => c.id === call.conversationId);
    if (dm && conversation) dm.send(conversation, text);
  }

  /** Joins the call of an invitation card. */
  function joinInvite(code: string, media: DmCallMedia) {
    if (inCall || connecting) return;
    void joinRoom(code, '', media === 'video');
  }

  async function createRoom() {
    if (!config || creating) return;
    setCreating(true);
    setHomeError(null);
    setRoomLimit(false);
    try {
      const token = await auth.getAccessToken();
      if (!token) return;
      const room = await rooms.createRoom(token);
      setOwnedCode(room.code);
      await joinRoom(room.code, '');
    } catch (error) {
      const failure = describeStartError(error);
      setHomeError(failure.message);
      setRoomLimit(failure.action === 'manage_rooms');
    } finally {
      setCreating(false);
    }
  }

  /** Joins one of this account's open rooms again (leaving the current call first). */
  async function joinOwnRoom(code: string) {
    setSettingsOpen(false);
    if (inCall || connecting) await session.leave();
    setOwnedCode(code);
    await joinRoom(code, '');
  }

  async function toggleContentProtection() {
    if (!info) return;
    try {
      const enabled = await window.hostbridge.setContentProtection(!info.contentProtection);
      setInfo({ ...info, contentProtection: enabled });
    } catch {
      // the previous state stays
    }
  }

  async function changeOpacity(value: number) {
    setInfo((current) => (current ? { ...current, opacity: value } : current)); // slider follows the hand
    try {
      const applied = await window.hostbridge.setOpacity(value);
      setInfo((current) => (current ? { ...current, opacity: applied } : current));
    } catch {
      // the window keeps its previous opacity
    }
  }

  async function toggleClickThrough(on: boolean) {
    try {
      const applied = await window.hostbridge.setClickThrough(on);
      setInfo((current) => (current ? { ...current, clickThrough: applied } : current));
      setClickThroughRefused(on && !applied);
      if (on && applied) setSettingsOpen(false); // the window ignores the mouse now
    } catch {
      setClickThroughRefused(on);
    }
  }

  async function leaveAndSignOut() {
    await session.leave();
    await auth.logout();
  }

  const joinPanel = (
    <div className="m-auto grid w-full max-w-md animate-rise justify-items-center gap-[clamp(0.5rem,2.5vh,1.5rem)] py-2 text-center short:py-0">
      <p className="eyebrow short:hidden">Calls, quietly</p>
      <h2 className="short:sr-only text-[clamp(1.75rem,6vh,3rem)] leading-[1.05] font-semibold tracking-tight">
        {account.status === 'signedIn' ? 'Start or join a call' : 'Join a call'}
      </h2>
      <p className="text-[clamp(0.875rem,2.2vh,1.125rem)] text-muted short:hidden">
        {account.status === 'signedIn'
          ? 'Create a room and share its code, or enter a code you were given.'
          : 'Enter a room code as a guest, or sign in to create rooms.'}
      </p>
      {connecting && (
        <p role="status" className="pill-glass text-muted">
          Connecting…
        </p>
      )}
      {account.status === 'signedIn' ? (
        <div className="grid w-full gap-4">
          <button
            type="button"
            onClick={() => void createRoom()}
            disabled={!config || creating || connecting}
            className="btn btn-primary w-full py-[clamp(0.5rem,2vh,1rem)] text-[clamp(0.875rem,2.4vh,1.125rem)]"
          >
            <VideoPlusIcon />
            {creating ? 'Creating…' : 'Create room'}
          </button>
          <JoinForm
            busy={connecting}
            disabled={!config}
            askName={false}
            prefill={linkedCode}
            onJoin={(code, name) => void joinRoom(code, name)}
          />
        </div>
      ) : (
        <div className="grid w-full justify-items-center gap-4 text-left">
          <h3 className="text-xl font-semibold tracking-tight short:sr-only">Join as a guest</h3>
          <JoinForm
            busy={connecting}
            disabled={!config}
            prefill={linkedCode}
            onJoin={(code, name) => void joinRoom(code, name)}
          />
          <button
            type="button"
            onClick={() => setShowAuth(true)}
            className="btn-secondary-glass w-full [&_svg]:size-5"
          >
            <LogInIcon />
            Sign in to create rooms
          </button>
        </div>
      )}
    </div>
  );

  return (
    <SubtitleSenderContext.Provider value={senderForUser}>
      <TitleBar
        clickThroughKey={info?.clickThrough ? formatAccelerator(keymap.toggleClickThrough) : null}
      />
      <div className="h-screen pt-9">
        <main
          className={
            inCall
              ? `flex h-full flex-col gap-3 overflow-hidden ${locked ? 'px-3 pb-2 pt-3' : 'px-5 py-3'}`
              : 'mx-auto flex h-full max-w-6xl flex-col gap-2 overflow-hidden px-5 py-3 short:py-1 sm:px-8 sm:py-4 short:sm:py-1'
          }
        >
          {showPill && (
            // The header is hidden while locked; this small pill is the way out and keeps the
            // privacy and live mic / camera / share indicators visible. Only the pill takes clicks.
            <div
              data-testid="locked-pill"
              className={`pill-glass fixed top-11 z-50 gap-1.5 px-1.5 py-1 text-xs left-2`}
            >
              {state.micEnabled && (
                <span role="img" aria-label="Microphone is on" className="text-accent">
                  <MicIcon />
                </span>
              )}
              {state.cameraEnabled && (
                <span role="img" aria-label="Camera is on" className="text-accent">
                  <CameraIcon />
                </span>
              )}
              {state.sharing && (
                <span role="img" aria-label="Sharing your screen" className="text-accent">
                  <ScreenIcon />
                </span>
              )}
              {info && (
                <span
                  role="img"
                  aria-label={
                    info.contentProtection ? 'Hidden from screen share' : 'Visible in screen share'
                  }
                  title={
                    info.contentProtection ? 'Hidden from screen share' : 'Visible in screen share'
                  }
                  className={info.contentProtection ? 'text-ok' : 'text-danger'}
                >
                  <ShieldIcon off={!info.contentProtection} />
                </span>
              )}
            </div>
          )}
          {inCall && locked && (
            // Locked: the header is hidden, so this subtle button is the always-reachable way out.
            <button
              type="button"
              onClick={() => setLocked(false)}
              aria-label="Unlock view"
              title="Unlock view"
              className="ctl-glass fixed top-11 right-2 z-50 !h-8 !w-8 opacity-40 transition-opacity hover:opacity-100 focus-visible:opacity-100"
            >
              <LockIcon />
            </button>
          )}
          <header
            hidden={inCall && locked}
            className={`shrink-0 items-center justify-between gap-4 ${inCall && locked ? 'hidden' : 'flex'}`}
          >
            <div className="flex shrink-0 items-center gap-3">
              <LogoMark />
              <h1 className="text-lg font-semibold tracking-tight">HostBridge</h1>
              {inCall && <MeetingTimer chat={session.chat} />}
            </div>
            <div className="flex min-w-0 items-center gap-3 text-sm">
              {info && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('privacy');
                    setSettingsOpen(true);
                  }}
                  aria-label={
                    info.contentProtection
                      ? 'Hidden from screen share. Open privacy settings'
                      : 'Visible in screen share. Open privacy settings'
                  }
                  title={
                    info.contentProtection ? 'Hidden from screen share' : 'Visible in screen share'
                  }
                  className={`pill-glass gap-1.5 px-2.5 py-1 text-xs ${info.contentProtection ? 'text-ok' : 'text-danger'}`}
                >
                  <ShieldIcon off={!info.contentProtection} />
                  <span className="min-[900px]:hidden">
                    {info.contentProtection ? 'Hidden' : 'Visible'}
                  </span>
                  <span className="hidden min-[900px]:inline">
                    {info.contentProtection
                      ? 'Hidden from screen share'
                      : 'Visible in screen share'}
                  </span>
                </button>
              )}
              {inCall && (
                <button
                  type="button"
                  onClick={() => setLocked(!locked)}
                  aria-pressed={locked}
                  aria-label={locked ? 'Unlock view' : 'Lock view'}
                  title={
                    locked
                      ? 'Unlock view (show names and icons on hover again)'
                      : 'Lock view (no names or icons on hover)'
                  }
                  className={`h-11 w-11 ${locked ? 'ctl-glass-on' : 'ctl-glass'}`}
                >
                  <LockIcon open={!locked} />
                </button>
              )}
              {inCall && <SubtitleToggle subtitles={subtitles} />}
              {inCall && (staged || state.participants.length > 1) && (
                <button
                  type="button"
                  onClick={() => toggleSidebarTab('people')}
                  aria-pressed={participantsOpen && shownTab === 'people'}
                  aria-label={
                    participantsOpen && shownTab === 'people'
                      ? 'Hide participants'
                      : `Show participants (${state.participants.length})`
                  }
                  title={
                    participantsOpen && shownTab === 'people'
                      ? 'Hide participants'
                      : 'Show participants'
                  }
                  className={`h-11 w-11 ${participantsOpen && shownTab === 'people' ? 'ctl-glass-on' : 'ctl-glass'}`}
                >
                  <UsersIcon />
                </button>
              )}
              {inCall && (
                <ChatToggle
                  chat={session.chat}
                  showing={participantsOpen && shownTab === 'chat'}
                  onClick={() => toggleSidebarTab('chat')}
                />
              )}
              {inCall && isHost && (
                <button
                  type="button"
                  onClick={() => toggleSidebarTab('admin')}
                  aria-pressed={participantsOpen && shownTab === 'admin'}
                  aria-label={
                    participantsOpen && shownTab === 'admin'
                      ? 'Hide admin controls'
                      : 'Show admin controls'
                  }
                  title={
                    participantsOpen && shownTab === 'admin'
                      ? 'Hide admin controls'
                      : 'Show admin controls'
                  }
                  className={`h-11 w-11 ${participantsOpen && shownTab === 'admin' ? 'ctl-glass-on' : 'ctl-glass'}`}
                >
                  <SlidersIcon />
                </button>
              )}
              {account.status === 'signedIn' && account.user ? (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab(updateReady ? 'about' : 'profile');
                    setSettingsOpen(true);
                  }}
                  aria-label={`Signed in as ${account.user.displayName}${updateReady ? '. An update is available' : ''}`}
                  title={updateReady ? 'An update is available' : account.user.displayName}
                  className="ctl-glass relative h-11 w-11 text-lg font-semibold text-accent"
                >
                  {account.user.displayName.slice(0, 1).toUpperCase()}
                  {updateReady && (
                    <span
                      aria-hidden
                      className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-accent"
                    />
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab(updateReady ? 'about' : 'audio');
                    setSettingsOpen(true);
                  }}
                  aria-label={updateReady ? 'Settings, an update is available' : 'Settings'}
                  title={updateReady ? 'An update is available' : 'Settings'}
                  className="ctl-glass relative h-11 w-11"
                >
                  <GearIcon />
                  {updateReady && (
                    <span
                      aria-hidden
                      className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-accent"
                    />
                  )}
                </button>
              )}
            </div>
          </header>

          {failed && (
            <p role="alert" className={alertClass}>
              Could not read app information.
            </p>
          )}

          {shownError && (
            <p role="alert" className={alertClass}>
              {describeError(shownError)}
            </p>
          )}

          {homeError && (
            <div role="alert" className={`${alertClass} flex flex-wrap items-center gap-4`}>
              <span>{homeError}</span>
              {roomLimit && (
                <button
                  type="button"
                  onClick={() => {
                    setSettingsTab('myrooms');
                    setSettingsOpen(true);
                  }}
                  className="btn-secondary-glass px-4 py-2"
                >
                  Manage rooms
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setHomeError(null);
                  setRoomLimit(false);
                }}
                className="btn-secondary-glass ml-auto px-4 py-2"
              >
                Dismiss
              </button>
            </div>
          )}

          {inCall && dm && account.status === 'signedIn' && account.user && roomCode && (
            <StoredChatBridge
              store={dm}
              chat={session.chat}
              roomCode={roomCode}
              myId={account.user.id}
            />
          )}

          {account.status === 'loading' ? (
            <HomeSkeleton label="Checking your sign-in…" />
          ) : inCall ? (
            <HistoryCodeContext.Provider value={hostCode ? null : historyCode}>
              <CallView
                state={state}
                roomCode={roomCode}
                participantsOpen={participantsOpen}
                sidebarTab={shownTab}
                chat={session.chat}
                pinnedIds={pinnedIds}
                onTogglePin={(id) => setPinnedIds((current) => togglePin(current, id))}
                locked={locked}
                onFullWindowChange={setTileFull}
                subtitlesShown={subtitles.enabled}
                subtitleBar={(codePill, _controlsVisible, onFullChange) => (
                  <>
                    <SubtitleBar
                      subtitles={subtitles}
                      nameOf={subtitleNameOf}
                      codePill={codePill}
                      onFullChange={onFullChange}
                      className="mt-2"
                      onAnswer={answers.enabled ? answers.answerThis : undefined}
                      scrollToLatest={subtitlePrefs.scrollToLatest}
                      answerBusy={answers.busy}
                      answerList={answers.answers}
                      answerProblem={answers.status}
                      onOpenSettings={(tab) => {
                        setSettingsTab(tab);
                        setSettingsOpen(true);
                      }}
                      onCancelAnswer={answers.cancel}
                      onCopyAnswer={copyAnswerText}
                      peopleAllowed={subtitlePrefs.subtitleOthers || subtitlePrefs.subtitleMyVoice}
                      screenAllowed={subtitlePrefs.subtitleOthers || subtitlePrefs.subtitleMySound}
                    />
                  </>
                )}
                owner={
                  hostCode !== null && account.user
                    ? {
                        code: hostCode,
                        selfIdentity: `user:${account.user.id}`,
                        rooms,
                        getAccessToken: auth.getAccessToken,
                      }
                    : null
                }
                onToggleMicrophone={() => void session.toggleMicrophone()}
                onToggleCamera={() => void session.toggleCamera()}
                onStartShare={(withAudio) => void session.startShare(withAudio)}
                onStopShare={() => void session.stopShare()}
                onWatch={(id) => session.watchShare(id)}
                onUnwatch={(id) => session.unwatchShare(id)}
                onLeave={() => void session.leave()}
                {...(session.quality ? { quality: session.quality } : {})}
              />
            </HistoryCodeContext.Provider>
          ) : dm && account.status === 'signedIn' && account.user ? (
            <MessagingHome
              store={dm}
              myId={account.user.id}
              myName={account.user.displayName}
              initialView="rooms"
              callsDisabled={connecting}
              rooms={
                <>
                  {joinPanel}
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsTab('myrooms');
                      setSettingsOpen(true);
                    }}
                    className="btn-secondary-glass btn-sm mx-auto mt-2 shrink-0"
                  >
                    My rooms
                  </button>
                </>
              }
              onCall={(conversation, media) => void callFromConversation(conversation, media)}
              onJoin={joinInvite}
              onOpenSettings={() => {
                setSettingsTab(updateReady ? 'about' : 'profile');
                setSettingsOpen(true);
              }}
            />
          ) : (
            <div className="-m-2 flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto p-2 [scrollbar-width:none]">
              {account.status !== 'signedIn' && showAuth && (
                <button
                  type="button"
                  onClick={() => setShowAuth(false)}
                  aria-label="Back to join a call"
                  className="btn-secondary-glass shrink-0 gap-2 self-start px-4 py-2"
                >
                  <BackIcon />
                  Back
                </button>
              )}
              {account.status !== 'signedIn' && showAuth ? (
                <div className="m-auto grid w-full justify-items-center gap-4 short:gap-2">
                  <AuthForm
                    busy={account.busy}
                    error={account.error}
                    onLogin={(email, password) => void auth.login(email, password)}
                    onRegister={(email, password, name) =>
                      void auth.register(email, password, name)
                    }
                  />
                </div>
              ) : (
                joinPanel
              )}
            </div>
          )}

          {incoming.call && (
            <IncomingCallPrompt
              call={incoming.call}
              inCall={inCall || connecting}
              isHost={inCall && hostCode !== null}
              onDecline={(c) => {
                incoming.dismiss(c.messageId);
                // No busy signal exists in the API: a plain chat text tells the caller instead.
                if (inCall || connecting) {
                  sendToCaller(c, 'I am in another call, I will call you back');
                }
              }}
              onAddToCall={(c) => {
                // No call-invite endpoint for an existing room: the join link goes as a chat text.
                const link = hostCode ? buildJoinLink(hostCode) : null;
                incoming.dismiss(c.messageId);
                if (link) sendToCaller(c, link);
              }}
              onAccept={(c, media) => {
                incoming.dismiss(c.messageId);
                setSettingsOpen(false);
                joinInvite(c.roomCode, media);
              }}
            />
          )}

          {settingsOpen && (
            <Suspense fallback={null}>
              <SettingsDialog
                state={state}
                inCall={inCall}
                user={account.user}
                info={info}
                initialTab={settingsTab}
                subtitlesRunning={subtitles.enabled}
                devices={devices}
                keymap={{
                  value: keymap,
                  set: (action, accelerator) => window.hostbridge.setShortcut(action, accelerator),
                  onChanged: setKeymap,
                  enabled: keyEnabled,
                  setEnabled: (action, enabled) => window.hostbridge.setKeyEnabled(action, enabled),
                  onEnabledChanged: refreshKeyEnabled,
                }}
                myRooms={
                  account.status === 'signedIn'
                    ? {
                        rooms,
                        getAccessToken: auth.getAccessToken,
                        currentCode: inCall ? roomCode : null,
                        onJoin: (code) => void joinOwnRoom(code),
                        onEndedCurrent: () => void session.leave(),
                        ...(dm ? { dm } : {}),
                      }
                    : null
                }
                owner={
                  inCall && hostCode !== null && account.user
                    ? {
                        code: hostCode,
                        selfIdentity: `user:${account.user.id}`,
                        rooms,
                        getAccessToken: auth.getAccessToken,
                        onEnded: () => void session.leave(),
                      }
                    : null
                }
                onToggleMicrophone={() => void session.toggleMicrophone()}
                onToggleCamera={() => void session.toggleCamera()}
                onToggleContentProtection={() => void toggleContentProtection()}
                onChangeOpacity={(value) => void changeOpacity(value)}
                onToggleClickThrough={(on) => void toggleClickThrough(on)}
                clickThroughRefused={clickThroughRefused}
                clickThroughKey={formatAccelerator(keymap.toggleClickThrough)}
                discovery={dm && account.status === 'signedIn' ? { store: dm } : null}
                onSignOut={() => {
                  setSettingsOpen(false);
                  void leaveAndSignOut();
                }}
                onClose={() => {
                  setSettingsOpen(false);
                }}
              />
            </Suspense>
          )}
        </main>
      </div>
    </SubtitleSenderContext.Provider>
  );
}
