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
import { SubtitleToggle } from './components/SubtitleToggle';
import { useBrowser } from './hooks/useBrowser';
import { useComputerSound } from './hooks/useComputerSound';
import { saveCaptionPosition, useSubtitlePrefs } from './hooks/useSubtitlePrefs';
import { useHistoryRecorder } from './hooks/useHistoryRecorder';
import { sourceKind, sourceParticipantId } from './subtitles/types';
import {
  acceleratorFromKeyEvent,
  type Conversation,
  type DmCallMedia,
  type InAppKeymapAction,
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
import { useCallSounds } from './hooks/useCallSounds';
import { useAlerts } from './messaging/alertPrefs';
import { IncomingCallPrompt } from './components/messaging/IncomingCallPrompt';
import { StoredChatBridge } from './components/StoredChatBridge';
import { useFloats } from './hooks/useFloats';
import { setGlass } from './hooks/useGlass';
import { useWindowShown } from './hooks/useWindowShown';
import { CallView } from './components/CallView';
import { ChatToggle, type SidebarTab } from './components/CallSidebar';
import { MeetingTimer } from './components/MeetingTimer';
import { CallStates, CallStatesPill } from './components/CallStates';
import { TitleBar } from './components/TitleBar';
import { JoinForm } from './components/JoinForm';
import {
  CrownIcon,
  BackIcon,
  GearIcon,
  LockIcon,
  LogoMark,
  ScreenIcon,
  GlobeIcon,
  ShieldIcon,
  UsersIcon,
  LogInIcon,
  VideoPlusIcon,
  ExpandIcon,
} from './components/Icons';
import { dropGone, isStaged, togglePin } from './components/layout';
import { useUpdateStatus } from './components/useUpdateStatus';
import type { SettingsTarget } from './components/SettingsDialog';
import { describeError } from './realtime/errorMessages';
import { useAutoHideError } from './hooks/useAutoHideError';
import type { CallSessionApi } from './realtime/callSession';
import type { DeviceKind } from './realtime/types';

// Settings is not on the first screen, so its code loads when it is first opened.
const SettingsDialog = lazy(() =>
  import('./components/SettingsDialog').then((m) => ({ default: m.SettingsDialog })),
);

/** The in-app keys, in the order they are matched. */
const IN_APP_ACTIONS: readonly InAppKeymapAction[] = [
  'toggleMicrophone',
  'toggleCamera',
  'toggleLock',
  'toggleSubtitles',
];

/** How long the way out is named after everything but the view is hidden. */
const BARE_HINT_MS = 4000;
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
  /** The room of a call you started from a chat, until somebody answers. */
  const [callingCode, setCallingCode] = useState<string | null>(null);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const browser = useBrowser();
  const floats = useFloats();
  const plainPanels = floats.prefs.plainPanels;
  useEffect(() => setGlass(plainPanels ? 'off' : 'on'), [plainPanels]);
  /** The browser is in this window (not in its own, ADR-0039). Until main answers: the setting. */
  const browserHere =
    browser.active && !(browser.state.open ? browser.state.detached : floats.prefs.browser);
  /** Sign in and sign up live on their own screen, opened from the join screen. */
  const [showAuth, setShowAuth] = useState(false);
  const devices = useMemo(
    () => ({
      list: () => session.listDevices(),
      set: (kind: DeviceKind, id: string) => void session.setDevice(kind, id),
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
  const [settingsPage, setSettingsPage] = useState<SettingsTarget>('home');
  const openSettings = useCallback((page: SettingsTarget = 'home') => {
    setSettingsPage(page);
    setSettingsOpen(true);
  }, []);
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
  /** Set while the browser fills the window: leaves that. */
  const [exitBrowserFull, setExitBrowserFull] = useState<(() => void) | null>(null);
  const onFullWindowChange = useCallback((full: boolean, exit?: () => void) => {
    setTileFull(full);
    setExitBrowserFull(() => exit ?? null);
  }, []);
  const showPill =
    inCall &&
    (tileFull || locked) &&
    (state.micEnabled || state.cameraEnabled || state.sharing || info !== null);
  /** Full window and locked: only the view is on screen, without the title bar. */
  const bare = inCall && tileFull && locked;
  const [bareHint, setBareHint] = useState(false);
  useEffect(() => {
    setBareHint(bare);
    if (!bare) return;
    const timer = setTimeout(() => setBareHint(false), BARE_HINT_MS);
    return () => clearTimeout(timer);
  }, [bare]);
  const setLive = floats.setLive;
  useEffect(
    () =>
      setLive({
        mic: inCall && state.micEnabled,
        camera: inCall && state.cameraEnabled,
        sharing: inCall && state.sharing,
      }),
    [setLive, inCall, state.micEnabled, state.cameraEnabled, state.sharing],
  );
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
  // You called someone: it rings on your side until somebody is in the call with you.
  const answered = state.participants.some((participant) => !participant.isLocal);
  useEffect(() => {
    if (answered || state.status === 'disconnected' || state.status === 'failed') {
      setCallingCode(null);
    }
  }, [answered, state.status]);
  useCallSounds({
    incoming: incoming.call?.messageId ?? null,
    inCall,
    calling: callingCode === roomCode && state.status === 'connected' && !answered,
  });
  const staged = isStaged(state, pinnedIds);
  // The sidebar never opens by itself over the browser.
  const participantsOpen = sidebarChoice ?? (staged && !browserHere);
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
    inCall,
    autoCopyLines: subtitlePrefs.autoCopyLines,
  });
  const sharingSound = state.participants.some((p) => p.isLocal && p.ownShareAudioTrack);
  const computerSound = useComputerSound(
    subtitles.enabled &&
      subtitles.status.state === 'on' &&
      subtitlePrefs.subtitleMySound &&
      !sharingSound,
  );
  const feederInput = useMemo(
    () => ({
      participants: state.participants,
      others: subtitlePrefs.subtitleOthers,
      othersScreen: subtitlePrefs.subtitleOthersScreen,
      myVoice: subtitlePrefs.subtitleMyVoice,
      mySound: subtitlePrefs.subtitleMySound,
      computerSound: computerSound.track,
      lines: subtitles.lines,
    }),
    [
      state.participants,
      subtitlePrefs.subtitleOthers,
      subtitlePrefs.subtitleOthersScreen,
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
    nameOf: subtitleNameOf,
    isOwnVoice,
    saveOwnVoice: subtitlePrefs.subtitleMyVoice,
  });
  // Tell the others (a tiny notice over the chat data channel) while your subtitles are on, and
  // whether you save them as history.
  const subtitlesEnabled = subtitles.enabled;
  useEffect(() => {
    session.chat.setSubtitlesOn(inCall && subtitlesEnabled, recordHistory);
  }, [session, inCall, subtitlesEnabled, recordHistory]);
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

  // The subtitles shortcut does the same as the header button.
  const toggleSubtitlesRef = useRef<() => void>(() => undefined);
  toggleSubtitlesRef.current = () => {
    if (!subtitles.available) return;
    subtitles.setEnabled(!subtitles.enabled);
  };

  // In-app shortcuts (microphone, camera, lock, subtitles). The hide/show key is global and lives in main.
  const runAction = (action: InAppKeymapAction) => {
    if (action === 'toggleMicrophone') void session.toggleMicrophone();
    else if (action === 'toggleCamera') void session.toggleCamera();
    else if (action === 'toggleLock') setLocked((current) => !current);
    else if (action === 'toggleSubtitles') toggleSubtitlesRef.current();
  };
  const runActionRef = useRef(runAction);
  runActionRef.current = runAction;

  useEffect(() => {
    if (!inCall || settingsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      const pressed = acceleratorFromKeyEvent(event);
      if (!pressed) return;
      const action = IN_APP_ACTIONS.find(
        (item) =>
          keyEnabled[item] && normalizeAccelerator(pressed) === normalizeAccelerator(keymap[item]),
      );
      if (!action) return;
      runActionRef.current(action);
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inCall, settingsOpen, keymap, keyEnabled]);

  // The same keys pressed while the website has the keyboard: main sends the action's name.
  const onShortcut = browser.onShortcut;
  useEffect(() => {
    if (!inCall || settingsOpen) return;
    return onShortcut((action) => {
      if (keyEnabled[action]) runActionRef.current(action);
    });
  }, [inCall, settingsOpen, keyEnabled, onShortcut]);

  const closeBrowser = browser.close;

  // Browser mode belongs to a call; it ends when the call ends for any reason.
  useEffect(() => {
    if (!inCall && !connecting) closeBrowser();
  }, [inCall, connecting, closeBrowser]);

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
      setCallingCode(code);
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

  // Mic, camera, screen share and capture hiding while the header is covered, and the ways out.
  // They sit in the title bar, so nothing lies over the view (a website would cover them).
  const liveStates = {
    mic: state.micEnabled,
    camera: state.cameraEnabled,
    sharing: state.sharing,
  };
  const live = state.micEnabled || state.cameraEnabled || state.sharing;
  const statePill = showPill && (
    <CallStatesPill {...liveStates} hidden={info?.contentProtection ?? null} />
  );
  const unlockButton = inCall && locked && (
    // Locked: the header is hidden, so this subtle button is the always-reachable way out.
    <button
      type="button"
      onClick={() => setLocked(false)}
      aria-label="Unlock view"
      title="Unlock view"
      className="ctl-glass !h-7 !w-7 [&_svg]:size-4"
    >
      <LockIcon />
    </button>
  );
  /** The header is covered or hidden, so these sit in the title bar. */
  const lockButton = inCall && tileFull && !locked && (
    <button
      type="button"
      onClick={() => setLocked(true)}
      aria-label="Lock view"
      title="Lock view (hide everything but the view)"
      className="ctl-glass !h-7 !w-7 [&_svg]:size-4"
    >
      <LockIcon open />
    </button>
  );
  const stopShareButton = inCall && locked && state.sharing && (
    <button
      type="button"
      onClick={() => void session.stopShare()}
      aria-label="Stop sharing"
      title="Stop sharing"
      className="ctl-glass !h-7 !w-7 text-danger [&_svg]:size-4"
    >
      <ScreenIcon off />
    </button>
  );
  const exitFullButton = exitBrowserFull && !locked && (
    <button
      type="button"
      onClick={exitBrowserFull}
      aria-label="Exit full window"
      title="Exit full window"
      className="ctl-glass !h-7 !w-7 [&_svg]:size-4"
    >
      <ExpandIcon shrink />
    </button>
  );
  const titleControls = statePill || unlockButton || lockButton || exitFullButton;
  const lockKey = keyEnabled.toggleLock ? `${formatAccelerator(keymap.toggleLock)} or Esc` : 'Esc';
  /**
   * What stays when only the view is on screen: how to get back, for a moment, and what is live
   * (never hidden). A website would cover it, so there it is a thin row above the page.
   */
  const bareStatus = bare && (bareHint || live) && (
    <div
      data-testid="bare-status"
      className={`fixed top-0 z-[60] flex items-center gap-2 text-xs text-muted select-none ${browserHere ? 'titlebar-drag inset-x-0 h-6 justify-center bg-bg px-2 [&_svg]:size-3.5' : 'pill-glass pointer-events-none left-2 !top-2 px-2 py-0.5 opacity-70 [&_svg]:size-4'}`}
    >
      {live && (
        <span className="flex items-center gap-1.5">
          <CallStates {...liveStates} />
        </span>
      )}
      {bareHint && <span role="status">{lockKey} to unlock</span>}
      {browserHere && !bareHint && (
        <span data-testid="website-host" className="min-w-0 truncate">
          {browser.state.site}
        </span>
      )}
    </div>
  );
  const barHeight = !bare
    ? ''
    : bareStatus && browserHere
      ? '[--title-bar:1.5rem]'
      : '[--title-bar:0px]';

  return (
    <SubtitleSenderContext.Provider value={senderForUser}>
      {bareStatus}
      {!bare && (
        <TitleBar
          clickThroughKey={info?.clickThrough ? formatAccelerator(keymap.toggleClickThrough) : null}
          site={browserHere ? browser.state.site : ''}
          sendingToChat={
            subtitles.enabled &&
            browser.state.pasteMode === 'send' &&
            browser.state.pasteStatus !== 'elsewhere'
          }
        >
          {titleControls ? (
            <>
              {statePill}
              {stopShareButton}
              {lockButton}
              {unlockButton}
              {exitFullButton}
            </>
          ) : null}
        </TitleBar>
      )}
      <div className={`h-screen pt-(--title-bar) ${barHeight}`}>
        <main
          className={
            inCall
              ? `flex h-full flex-col gap-3 overflow-hidden ${locked ? 'px-3 pb-2 pt-3' : 'px-5 py-3'} ${browserHere && !locked ? 'short:gap-1.5 short:py-1' : ''}`
              : 'mx-auto flex h-full max-w-6xl flex-col gap-2 overflow-hidden px-5 py-3 short:py-1 sm:px-8 sm:py-4 short:sm:py-1'
          }
        >
          <header
            hidden={inCall && (locked || tileFull)}
            className={`shrink-0 items-center justify-between gap-4 ${inCall && (locked || tileFull) ? 'hidden' : 'flex'}`}
          >
            <div className="flex shrink-0 items-center gap-3">
              <LogoMark />
              {/* In a narrow call the buttons need the room; the title bar already says the name. */}
              <h1
                className={`text-lg font-semibold tracking-tight ${inCall && browser.available ? 'max-[760px]:sr-only' : ''}`}
              >
                HostBridge
              </h1>
              {inCall && <MeetingTimer chat={session.chat} />}
            </div>
            <div className="flex min-w-0 items-center gap-3 text-sm">
              {info && (
                <button
                  type="button"
                  onClick={() => openSettings('window')}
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
              {inCall && browser.available && (
                <button
                  type="button"
                  onClick={browser.active ? browser.close : browser.open}
                  aria-pressed={browser.active}
                  aria-label="Browser"
                  title={browser.active ? 'Close browser' : 'Open browser'}
                  className={`h-11 w-11 ${browser.active ? 'ctl-glass-on' : 'ctl-glass'}`}
                >
                  <GlobeIcon />
                </button>
              )}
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
                  <CrownIcon />
                </button>
              )}
              {!inCall && account.status === 'signedIn' && account.user ? (
                <button
                  type="button"
                  onClick={() => openSettings(updateReady ? 'about' : 'account')}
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
                  onClick={() => openSettings()}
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
                  onClick={() => openSettings('rooms')}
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
                onTogglePin={(id) => {
                  // A pinned person is shown where the browser is.
                  if (browserHere && !pinnedIds.includes(id)) browser.close();
                  setPinnedIds((current) => togglePin(current, id));
                }}
                locked={locked}
                onFullWindowChange={onFullWindowChange}
                screenshot={browser.state.screenshot}
                {...(subtitles.enabled
                  ? {
                      captions: {
                        lines: subtitles.lines,
                        status: subtitles.status,
                        listening: subtitles.listening,
                        ...(floats.prefs.captions ? { sendOut: floats.setCaptions } : {}),
                        onDetach: () => floats.set({ captions: true }),
                        nameOf: subtitleNameOf,
                        position: subtitlePrefs.captionPosition ?? null,
                        onMove: (position: number) => void saveCaptionPosition(position),
                        onOpenSettings: () => openSettings('subtitles'),
                      },
                    }
                  : {})}
                {...(browserHere
                  ? {
                      browser: {
                        state: browser.state,
                        navigate: browser.navigate,
                        command: browser.command,
                        setBounds: browser.setBounds,
                        onClose: browser.close,
                        onDetach: () => floats.set({ browser: true }),
                        setCaptions: browser.setCaptions,
                        onCaptionDrag: browser.onCaptionDrag,
                      },
                    }
                  : {})}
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
                onWatch={(id) => {
                  if (browserHere) browser.close();
                  session.watchShare(id);
                }}
                onUnwatch={(id) => session.unwatchShare(id)}
                onLeave={() => void session.leave()}
                devices={devices}
                onOpenSettings={() => openSettings()}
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
                    onClick={() => openSettings('rooms')}
                    className="btn-secondary-glass btn-sm mx-auto mt-2 shrink-0"
                  >
                    My rooms
                  </button>
                </>
              }
              onCall={(conversation, media) => void callFromConversation(conversation, media)}
              onJoin={joinInvite}
              onOpenSettings={() => openSettings()}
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
                updateReady={updateReady}
                initialPage={settingsPage}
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
                floats={floats}
                windowOptions={{
                  onToggleContentProtection: () => void toggleContentProtection(),
                  onChangeOpacity: (value) => void changeOpacity(value),
                  onToggleClickThrough: (on) => void toggleClickThrough(on),
                  clickThroughRefused,
                  both: floats.prefs.browser,
                  plainPanels,
                  onPlainPanels: (on) => floats.set({ plainPanels: on }),
                  clickThroughKey: formatAccelerator(keymap.toggleClickThrough),
                }}
                dm={dm && account.status === 'signedIn' ? dm : null}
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
