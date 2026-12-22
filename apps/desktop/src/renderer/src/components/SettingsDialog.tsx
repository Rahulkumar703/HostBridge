import {
  AiSettingsSkeleton,
  ContextSettingsSkeleton,
  SettingsTabSkeleton,
  SubtitleModelsSkeleton,
} from './skeletons/SettingsSkeletons';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTabKeys } from '../hooks/useTabKeys';
import { useScrollFade } from '../hooks/useScrollFade';
import type { AppInfo } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import type { CallState, DeviceKind, DeviceLists, VideoResolution } from '../realtime/types';
import type { KeyEnabled, Keymap, KeymapAction, SetShortcutResult } from '@hostbridge/shared';
import {
  CaptionsIcon,
  ExternalLinkIcon,
  InfoIcon,
  KeyIcon,
  KeyboardIcon,
  LogOutIcon,
  MicIcon,
  PencilIcon,
  PersonIcon,
  SparkIcon,
  UsersIcon,
  WindowIcon,
} from './Icons';
import { Dropdown, type DropdownOption } from './Dropdown';
import { MyRooms } from './MyRooms';
import { UpdateSettings } from './UpdateSettings';
import { Dialog, DialogClose } from './ui/Dialog';
import { Toggle } from './ui/Toggle';
import { DiscoverySwitch } from './messaging/DiscoverySwitch';
import type { DmStoreApi } from '../messaging/dmStore';
import { getGlass, setGlass } from '../hooks/useGlass';
import { setAlerts, useAlerts } from '../messaging/alertPrefs';
import { CAMERA_QUALITIES, CAMERA_QUALITY_LABEL, parseCameraQuality } from '@hostbridge/shared';
import { setVideoQualityPrefs, useVideoQualityPrefs } from '../realtime/videoQualityPrefs';
import { SCREEN_CHOICES, SCREEN_CHOICE_LABEL, parseScreenChoice } from '../realtime/videoQuality';

const KeyMapping = lazy(() =>
  import('./KeyMapping').then((module) => ({ default: module.KeyMapping })),
);
const ApiSettings = lazy(() =>
  import('./ApiSettings').then((module) => ({ default: module.ApiSettings })),
);
const AiSettings = lazy(() =>
  import('./AiSettings').then((module) => ({ default: module.AiSettings })),
);
const ContextSettings = lazy(() =>
  import('./ContextSettings').then((module) => ({ default: module.ContextSettings })),
);
const SubtitleModelSettings = lazy(() =>
  import('./SubtitleModelSettings').then((module) => ({ default: module.SubtitleModelSettings })),
);
const OwnerPanel = lazy(() =>
  import('./OwnerPanel').then((module) => ({ default: module.OwnerPanel })),
);

/** Privacy now lives inside the Window tab; opening it there also jumps to the Privacy group. */
export type SettingsOpenTab = SettingsTab | 'privacy' | 'answers';

export type SettingsTab =
  | 'audio'
  | 'video'
  | 'window'
  | 'subtitles'
  | 'apis'
  | 'ai'
  | 'context'
  | 'profile'
  | 'myrooms'
  | 'keys'
  | 'about';

interface SettingsDialogProps {
  /** Direct messages: the "Let others find me" switch lives in Profile. */
  discovery?: { store: DmStoreApi } | null;
  state: CallState;
  inCall: boolean;
  user: { displayName: string; email: string } | null;
  info: AppInfo | null;
  /** Present only for the owner of the room being joined; shows the owner controls inside My rooms. */
  owner: {
    code: string;
    selfIdentity: string;
    rooms: RoomsApi;
    getAccessToken(): Promise<string | null>;
    onEnded(): void;
  } | null;
  /** Present when signed in: the My rooms page. */
  myRooms: {
    rooms: RoomsApi;
    getAccessToken(): Promise<string | null>;
    currentCode: string | null;
    onJoin(code: string): void;
    onEndedCurrent(): void;
    dm?: DmStoreApi;
  } | null;
  keymap: {
    value: Keymap;
    set(action: KeymapAction, accelerator: string | null): Promise<SetShortcutResult>;
    onChanged(keymap: Keymap): void;
    enabled: KeyEnabled;
    setEnabled(action: KeymapAction, enabled: boolean): Promise<{ ok: boolean }>;
    onEnabledChanged(): void;
  };
  devices: {
    list(): Promise<DeviceLists>;
    set(kind: DeviceKind, deviceId: string): void;
    setResolution(resolution: VideoResolution): void;
  };
  initialTab?: SettingsOpenTab;
  /** Subtitles are on in the call: the model cannot be removed now. */
  subtitlesRunning?: boolean;
  onToggleMicrophone(): void;
  onToggleCamera(): void;
  onToggleContentProtection(): void;
  /** Window opacity, 0.3 to 1. Called on every slider move. */
  onChangeOpacity(opacity: number): void;
  /** Click-through on or off (mouse clicks go to the window behind). */
  onToggleClickThrough(on: boolean): void;
  /** Turning it on was refused (its key is not available, or the window is hidden). */
  clickThroughRefused: boolean;
  /** Display text of the key that turns click-through off, for example "Ctrl + Alt + T". */
  clickThroughKey: string;
  onSignOut(): void;
  onClose(): void;
}

/** One setting row: a Toggle on a glass row. */
function Switch({
  label,
  hint,
  on,
  onChange,
  disabled = false,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange(): void;
  disabled?: boolean;
}) {
  return (
    <div className="glass rounded-field px-4">
      <Toggle
        label={label}
        description={hint}
        checked={on}
        onChange={onChange}
        disabled={disabled}
      />
    </div>
  );
}

const settingsTabDomId = (id: SettingsTab) => `settings-tab-${id}`;

/** Every device list starts with the system default. */
function withDefault(devices: DropdownOption[] = []): DropdownOption[] {
  return [{ id: 'default', label: 'System default' }, ...devices];
}

const RESOLUTIONS: Array<{ id: VideoResolution; label: string }> = [
  { id: '360p', label: '360p (saves bandwidth)' },
  { id: '720p', label: '720p (recommended)' },
  { id: '1080p', label: '1080p (sharpest)' },
];

function Row({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-line py-3 last:border-0">
      <dt className="text-muted">{term}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** One place for everything that is not the call itself, so the call screen stays quiet. */
export function SettingsDialog({
  discovery,
  state,
  inCall,
  user,
  info,
  owner,
  myRooms,
  keymap,
  devices,
  initialTab = 'audio',
  subtitlesRunning = false,
  onToggleMicrophone,
  onToggleCamera,
  onToggleContentProtection,
  onChangeOpacity,
  onToggleClickThrough,
  clickThroughRefused,
  clickThroughKey,
  onSignOut,
  onClose,
}: SettingsDialogProps) {
  const [tab, setTab] = useState<SettingsTab>(
    initialTab === 'video'
      ? 'audio'
      : initialTab === 'privacy'
        ? 'window'
        : initialTab === 'answers'
          ? 'ai'
          : initialTab,
  );
  const privacyRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (initialTab !== 'privacy') return;
    const group = privacyRef.current;
    group?.scrollIntoView?.({ block: 'nearest' });
    group?.querySelector<HTMLElement>('button, input')?.focus();
  }, [initialTab]);
  const [lists, setLists] = useState<DeviceLists | null>(null);
  // Always on top lives in the main process (saved there); this page only shows and changes it.
  const [alwaysOnTop, setAlwaysOnTop] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    void window.hostbridge
      .getAlwaysOnTop()
      .then((on) => current && setAlwaysOnTop(on))
      .catch(() => undefined);
    return () => {
      current = false;
    };
  }, []);
  const [reduced, setReduced] = useState(getGlass() === 'off');
  const alerts = useAlerts();
  const videoPrefs = useVideoQualityPrefs();

  useEffect(() => {
    let cancelled = false;
    devices
      .list()
      .then((result) => {
        if (!cancelled) setLists(result);
      })
      .catch(() => {
        if (!cancelled) setLists({ audioInputs: [], audioOutputs: [], videoInputs: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [devices]);

  const tabs: Array<{ id: SettingsTab; label: string; icon: ReactNode }> = [
    { id: 'audio', label: 'Audio & video', icon: <MicIcon /> },
    { id: 'window', label: 'Window', icon: <WindowIcon /> },
    { id: 'subtitles', label: 'Subtitles', icon: <CaptionsIcon /> },
    { id: 'apis', label: 'APIs & keys', icon: <KeyIcon /> },
    { id: 'ai', label: 'AI', icon: <SparkIcon /> },
    { id: 'context', label: 'Context', icon: <PencilIcon /> },
    ...(user ? [{ id: 'profile' as const, label: 'Profile', icon: <PersonIcon /> }] : []),
    ...(myRooms ? [{ id: 'myrooms' as const, label: 'My rooms', icon: <UsersIcon /> }] : []),
    { id: 'keys', label: 'Key mapping', icon: <KeyboardIcon /> },
    { id: 'about', label: 'About', icon: <InfoIcon /> },
  ];

  const tabListRef = useRef<HTMLDivElement>(null);
  useScrollFade(tabListRef, tabs.length);
  // Keep the selected tab visible in the scrolling strip.
  useEffect(() => {
    document.getElementById(settingsTabDomId(tab))?.scrollIntoView?.({
      block: 'nearest',
      inline: 'nearest',
    });
  }, [tab]);

  const tabIds = tabs.map((item) => item.id);
  const onTabKeys = useTabKeys(tabIds, tab, setTab, settingsTabDomId, false);

  return (
    // A click on the dimmed area outside the card closes Settings, like Escape.
    <Dialog bare size="xl" title="Settings" backdropClose onClose={onClose}>
      <div className="grid h-[min(34rem,calc(100dvh-4.5rem))] w-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[13rem_1fr] md:grid-rows-1">
        <nav
          aria-label="Settings sections"
          className="glass-nav grid content-start gap-1 border-b border-line p-2 md:border-r md:border-b-0 md:p-4"
        >
          <p className="eyebrow hidden px-3 pt-2 pb-4 md:block">Settings</p>
          <div
            ref={tabListRef}
            role="tablist"
            aria-label="Settings pages"
            onKeyDown={onTabKeys}
            className="scroll-fade -m-1.5 flex gap-1 overflow-x-auto p-1.5 pr-10 scroll-px-10 [scrollbar-width:none] md:scroll-px-0 md:grid md:pr-1.5"
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={settingsTabDomId(item.id)}
                aria-selected={tab === item.id}
                tabIndex={tab === item.id ? 0 : -1}
                aria-controls="settings-panel"
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-full px-3 py-2 text-left whitespace-nowrap transition md:py-2.5 [&_svg]:size-5 ${tab === item.id ? 'gold-glass font-semibold text-accent-ink' : 'text-muted hover:text-fg'}`}
              >
                {item.icon}
                {item.label}
              </button>
            ))}
          </div>
        </nav>

        <div
          role="tabpanel"
          id="settings-panel"
          aria-labelledby={`settings-tab-${tab}`}
          className="relative flex min-h-0 flex-col"
        >
          {/* The title and Close sit outside the scrolling part, so they never leave the view. */}
          <div className="flex min-h-10 shrink-0 items-center px-4 pt-4 pb-3 pr-16 short:pt-2 short:pb-3 md:px-8 md:pt-8 md:pr-20 short:md:pt-3">
            <h2 className="text-2xl font-semibold tracking-tight short:text-xl">
              {tabs.find((item) => item.id === tab)?.label}
            </h2>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-x-hidden overflow-y-auto px-4 pt-2 pb-5 short:gap-2 short:pt-1.5 [scrollbar-width:none] md:gap-5 md:px-8 md:pb-8">
            {tab === 'audio' && (
              <>
                <Switch
                  label="Microphone"
                  hint={
                    inCall ? 'Send your voice to the room.' : 'Join a call to use your microphone.'
                  }
                  on={state.micEnabled}
                  onChange={onToggleMicrophone}
                />
                <Dropdown
                  label="Microphone source"
                  value={state.selectedDevices.audioInput ?? 'default'}
                  options={withDefault(lists?.audioInputs)}
                  onChange={(id) => devices.set('audioinput', id)}
                />
                <Dropdown
                  label="Speaker"
                  value={state.selectedDevices.audioOutput ?? 'default'}
                  options={withDefault(lists?.audioOutputs)}
                  onChange={(id) => devices.set('audiooutput', id)}
                />
                <Switch
                  label="Camera"
                  hint={inCall ? 'Send your video to the room.' : 'Join a call to use your camera.'}
                  on={state.cameraEnabled}
                  onChange={onToggleCamera}
                />
                <Dropdown
                  label="Camera source"
                  value={state.selectedDevices.videoInput ?? 'default'}
                  options={withDefault(lists?.videoInputs)}
                  onChange={(id) => devices.set('videoinput', id)}
                />
                <Dropdown
                  label="Video resolution"
                  value={state.videoResolution}
                  options={RESOLUTIONS}
                  onChange={(id) => devices.setResolution(id as VideoResolution)}
                />
                <section aria-label="Video quality" className="grid gap-3">
                  <h3 className="font-medium">Video quality</h3>
                  <Dropdown
                    label="Default camera quality"
                    value={videoPrefs.camera}
                    options={CAMERA_QUALITIES.map((id) => ({
                      id,
                      label: CAMERA_QUALITY_LABEL[id],
                    }))}
                    onChange={(id) => setVideoQualityPrefs({ camera: parseCameraQuality(id) })}
                  />
                  <Dropdown
                    label="Default screen share quality"
                    value={videoPrefs.screen}
                    options={SCREEN_CHOICES.map((id) => ({ id, label: SCREEN_CHOICE_LABEL[id] }))}
                    onChange={(id) => setVideoQualityPrefs({ screen: parseScreenChoice(id) })}
                  />
                  <p className="text-sm text-muted">
                    Used when you join a call. You can change them during a call with the Quality
                    button. Higher screen share choices use more CPU and bandwidth.
                  </p>
                </section>
                <p className="text-sm text-muted">
                  Your own video is shown mirrored to you. Others see it the normal way round.
                </p>
              </>
            )}

            {tab === 'window' && (
              <>
                <div className="grid gap-3 glass rounded-field p-4">
                  <div className="flex items-center justify-between gap-6">
                    <label htmlFor="window-opacity" className="font-medium">
                      Window transparency
                    </label>
                    <span className="text-muted tabular-nums">
                      {Math.round((info?.opacity ?? 1) * 100)}% solid
                    </span>
                  </div>
                  <input
                    id="window-opacity"
                    type="range"
                    min={30}
                    max={100}
                    step={5}
                    value={Math.round((info?.opacity ?? 1) * 100)}
                    disabled={!info}
                    onChange={(event) => onChangeOpacity(Number(event.target.value) / 100)}
                    className="w-full accent-accent"
                  />
                  <p className="text-sm text-muted">
                    Lower it to see what is behind the window. It never goes below 30%, so the
                    window always stays visible. Saved automatically.
                  </p>
                </div>
                <Switch
                  label="Reduce transparency"
                  hint="Use plain solid panels instead of frosted glass."
                  on={reduced}
                  onChange={() => {
                    setGlass(reduced ? 'on' : 'off');
                    setReduced(!reduced);
                  }}
                />
                <Switch
                  label="Always on top"
                  hint="Keeps HostBridge above other windows."
                  on={alwaysOnTop ?? true}
                  onChange={() =>
                    void window.hostbridge
                      .setAlwaysOnTop(!(alwaysOnTop ?? true))
                      .then(setAlwaysOnTop)
                      .catch(() => undefined)
                  }
                />
                <Switch
                  label="Click through the window"
                  hint="Mouse clicks go to the window behind it. Always off when the app starts."
                  on={info?.clickThrough ?? false}
                  onChange={() => onToggleClickThrough(!(info?.clickThrough ?? false))}
                />
                <p className="text-sm text-muted">
                  While it is on, this window ignores the mouse and Settings closes. Turn it off
                  with <kbd className="kbd-glass !text-xs">{clickThroughKey}</kbd>, or start
                  HostBridge again from the Start Menu.
                </p>
                {clickThroughRefused && (
                  <p role="alert" className="alert-glass p-3 text-sm">
                    Could not turn on click-through. Its key must be free ({clickThroughKey});
                    change it under Key mapping, and keep the window visible.
                  </p>
                )}
                <section aria-labelledby="settings-alerts-heading" className="grid gap-3 pt-2">
                  <h3 id="settings-alerts-heading" className="eyebrow">
                    Alerts
                  </h3>
                  <Switch
                    label="Incoming call popup"
                    hint="Show a popup when someone calls you from a chat. Off keeps HostBridge quiet."
                    on={alerts.popup}
                    onChange={() => setAlerts({ popup: !alerts.popup })}
                  />
                  <Switch
                    label="Desktop notifications"
                    hint={
                      alerts.popup
                        ? 'Show the caller name in a Windows notice while the window is hidden. No sound.'
                        : 'Turn on Incoming call popup first.'
                    }
                    on={alerts.notifications}
                    disabled={!alerts.popup}
                    onChange={() => {
                      const on = !alerts.notifications;
                      setAlerts({ notifications: on });
                      if (on && typeof Notification !== 'undefined') {
                        void Promise.resolve(Notification.requestPermission()).catch(
                          () => undefined,
                        );
                      }
                    }}
                  />
                  <Switch
                    label="Check for calls while hidden"
                    hint={
                      alerts.popup
                        ? 'Uses a little network and CPU while the window is hidden.'
                        : 'Turn on Incoming call popup first.'
                    }
                    on={alerts.hiddenCheck}
                    disabled={!alerts.popup}
                    onChange={() => setAlerts({ hiddenCheck: !alerts.hiddenCheck })}
                  />
                </section>
                <section
                  aria-labelledby="settings-privacy-heading"
                  ref={privacyRef}
                  className="grid gap-3 pt-2"
                >
                  <h3 id="settings-privacy-heading" className="eyebrow">
                    Privacy
                  </h3>
                  <Switch
                    label="Hide from screen share"
                    hint="Other people cannot see this window in a screen share or recording."
                    on={info?.contentProtection ?? true}
                    onChange={onToggleContentProtection}
                  />
                  <p className="text-sm text-muted">
                    Turn this off if you need to show this window in a screen share.
                  </p>
                </section>
              </>
            )}

            {tab === 'profile' && user && (
              <>
                <dl>
                  <Row term="Name">{user.displayName}</Row>
                  <Row term="Email">{user.email}</Row>
                </dl>
                {discovery && <DiscoverySwitch store={discovery.store} />}
                <div>
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="btn-secondary-glass btn btn-sm"
                  >
                    <LogOutIcon />
                    Sign out
                  </button>
                </div>
              </>
            )}

            {tab === 'myrooms' && myRooms && (
              <Suspense fallback={<SettingsTabSkeleton label="Loading" />}>
                <MyRooms
                  {...myRooms}
                  renderLive={
                    owner
                      ? () => (
                          <OwnerPanel
                            code={owner.code}
                            selfIdentity={owner.selfIdentity}
                            rooms={owner.rooms}
                            getAccessToken={owner.getAccessToken}
                            onEnded={() => {
                              owner.onEnded();
                              onClose();
                            }}
                          />
                        )
                      : undefined
                  }
                />
              </Suspense>
            )}

            <Suspense
              fallback={
                tab === 'subtitles' ? (
                  <SubtitleModelsSkeleton label="Loading" />
                ) : tab === 'ai' ? (
                  <AiSettingsSkeleton label="Loading" />
                ) : tab === 'context' ? (
                  <ContextSettingsSkeleton label="Loading" />
                ) : (
                  <SettingsTabSkeleton label="Loading" />
                )
              }
            >
              {tab === 'subtitles' && (
                <SubtitleModelSettings
                  api={window.hostbridge.subtitles}
                  history={window.hostbridge.history}
                  subtitlesRunning={subtitlesRunning}
                />
              )}

              {tab === 'apis' && <ApiSettings subtitlesRunning={subtitlesRunning} />}

              {tab === 'ai' && <AiSettings api={window.hostbridge.answers} />}

              {tab === 'context' && <ContextSettings api={window.hostbridge.answers} />}

              {tab === 'keys' && (
                <>
                  <p className="text-xs text-muted">Saved automatically.</p>
                  <KeyMapping
                    keymap={keymap.value}
                    set={keymap.set}
                    onChanged={keymap.onChanged}
                    enabled={keymap.enabled}
                    setEnabled={keymap.setEnabled}
                    onEnabledChanged={keymap.onEnabledChanged}
                  />
                </>
              )}
            </Suspense>

            {tab === 'about' && (
              <>
                <div className="grid gap-5 short:gap-3">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <p className="text-lg font-semibold">HostBridge</p>
                      <p className="text-xs text-muted">Calls and screen sharing</p>
                    </div>
                    <span className="pill-glass">
                      Version <span>{info?.version ?? '…'}</span>
                    </span>
                  </div>
                  <section aria-label="Updates" className="grid gap-2">
                    <h3 className="text-xs font-medium tracking-wide text-muted uppercase">
                      Updates
                    </h3>
                    <UpdateSettings version={info?.version ?? ''} inCall={inCall} />
                  </section>
                </div>
                <dl className="mt-2">
                  <Row term="Platform">{info?.platform ?? '…'}</Row>
                  <Row term="Hidden from screen capture">
                    {info ? (info.contentProtection ? 'On' : 'Off') : '…'}
                  </Row>
                  <Row term="Problem report">
                    <button
                      type="button"
                      onClick={() => void window.hostbridge.openLogs().catch(() => undefined)}
                      className="btn-secondary-glass btn btn-sm"
                    >
                      <ExternalLinkIcon />
                      Open logs folder
                    </button>
                  </Row>
                </dl>
              </>
            )}
          </div>

          {/* Last in the DOM so Tab goes tabs, then page, then Close; drawn top right. */}
          <DialogClose
            onClose={onClose}
            className="absolute top-4 right-4 short:top-2 md:top-8 md:right-8 short:md:top-3"
          />
        </div>
      </div>
    </Dialog>
  );
}
