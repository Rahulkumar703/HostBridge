import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useDialog } from '../hooks/useDialog';
import { useTabKeys } from '../hooks/useTabKeys';
import type { AppInfo } from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import type { CallState, DeviceKind, DeviceLists, VideoResolution } from '../realtime/types';
import type { KeyEnabled, Keymap, KeymapAction, SetShortcutResult } from '@hostbridge/shared';
import { CloseIcon } from './Icons';
import { Dropdown, type DropdownOption } from './Dropdown';
import { MyRooms } from './MyRooms';
import { UpdateSettings } from './UpdateSettings';

const KeyMapping = lazy(() =>
  import('./KeyMapping').then((module) => ({ default: module.KeyMapping })),
);
const SubtitleCloudSettings = lazy(() =>
  import('./SubtitleCloudSettings').then((module) => ({ default: module.SubtitleCloudSettings })),
);
const SubtitleModelSettings = lazy(() =>
  import('./SubtitleModelSettings').then((module) => ({ default: module.SubtitleModelSettings })),
);
const OwnerPanel = lazy(() =>
  import('./OwnerPanel').then((module) => ({ default: module.OwnerPanel })),
);

export type SettingsTab =
  | 'audio'
  | 'video'
  | 'window'
  | 'privacy'
  | 'subtitles'
  | 'profile'
  | 'myrooms'
  | 'room'
  | 'keys'
  | 'about';

interface SettingsDialogProps {
  state: CallState;
  inCall: boolean;
  user: { displayName: string; email: string } | null;
  info: AppInfo | null;
  /** Present only for the owner of the room being joined; shows the Room controls page. */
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
  initialTab?: SettingsTab;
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

function Switch({
  label,
  hint,
  on,
  onChange,
}: {
  label: string;
  hint: string;
  on: boolean;
  onChange(): void;
}) {
  return (
    <div className="flex items-center justify-between gap-6 rounded-field border border-line bg-bg p-4 shadow-inset">
      <div>
        <p className="font-medium">{label}</p>
        <p className="text-sm text-muted">{hint}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        onClick={onChange}
        className={`relative h-7 w-12 shrink-0 rounded-full border transition ${on ? 'border-transparent bg-accent' : 'border-line bg-surface-2'}`}
      >
        <span
          aria-hidden
          className={`absolute top-0.5 h-5.5 w-5.5 rounded-full transition-all ${on ? 'left-6 bg-accent-ink' : 'left-0.5 bg-muted'}`}
        />
      </button>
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
  const [tab, setTab] = useState<SettingsTab>(initialTab);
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
  const dialog = useDialog<HTMLDivElement>(onClose);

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

  const tabs: Array<{ id: SettingsTab; label: string }> = [
    { id: 'audio', label: 'Audio' },
    { id: 'video', label: 'Video' },
    { id: 'window', label: 'Window' },
    { id: 'privacy', label: 'Privacy' },
    { id: 'subtitles', label: 'Subtitles' },
    ...(user ? [{ id: 'profile' as const, label: 'Profile' }] : []),
    ...(myRooms ? [{ id: 'myrooms' as const, label: 'My rooms' }] : []),
    ...(owner ? [{ id: 'room' as const, label: 'Room controls' }] : []),
    { id: 'keys', label: 'Key mapping' },
    { id: 'about', label: 'About' },
  ];

  const tabIds = tabs.map((item) => item.id);
  const onTabKeys = useTabKeys(tabIds, tab, setTab, settingsTabDomId, false);

  return (
    <div
      ref={dialog.ref}
      {...dialog.props}
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      className="fixed inset-x-0 top-9 bottom-0 z-50 grid place-items-center bg-scrim/70 p-3 backdrop-blur-sm sm:p-6"
    >
      <div className="card grid h-[min(34rem,100%)] w-full max-w-4xl animate-rise grid-cols-1 grid-rows-[auto_minmax(0,1fr)] overflow-hidden md:grid-cols-[13rem_1fr] md:grid-rows-1">
        <nav
          aria-label="Settings sections"
          className="grid content-start gap-1 border-b border-line p-2 md:border-r md:border-b-0 md:p-4"
        >
          <p className="eyebrow hidden px-3 pt-2 pb-4 md:block">Settings</p>
          <div
            role="tablist"
            aria-label="Settings pages"
            onKeyDown={onTabKeys}
            className="flex gap-1 overflow-x-auto [scrollbar-width:none] md:grid"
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
                className={`shrink-0 rounded-field px-3 py-2 text-left whitespace-nowrap transition md:py-2.5 ${tab === item.id ? 'bg-surface-2 font-semibold text-accent shadow-raised' : 'text-muted hover:text-fg'}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>

        <div
          role="tabpanel"
          id="settings-panel"
          aria-labelledby={`settings-tab-${tab}`}
          className="grid content-start gap-4 overflow-y-auto p-4 [scrollbar-width:none] md:gap-5 md:p-8"
        >
          <div className="flex items-start justify-between gap-4">
            <h2 className="text-2xl font-semibold tracking-tight">
              {tabs.find((item) => item.id === tab)?.label}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title="Close"
              className="ctl h-10 w-10 shrink-0"
            >
              <CloseIcon />
            </button>
          </div>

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
            </>
          )}

          {tab === 'video' && (
            <>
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
              <p className="text-sm text-muted">
                Your own video is shown mirrored to you. Others see it the normal way round.
              </p>
            </>
          )}

          {tab === 'window' && (
            <>
              <div className="grid gap-3 rounded-field border border-line bg-bg p-4 shadow-inset">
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
                  Lower it to see what is behind the window. It never goes below 30%, so the window
                  always stays visible.
                </p>
              </div>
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
                While it is on, this window ignores the mouse and Settings closes. Turn it off with{' '}
                <kbd className="rounded-lg border border-line bg-surface-2 px-2 py-0.5 font-mono text-xs">
                  {clickThroughKey}
                </kbd>
                , or start HostBridge again from the Start Menu.
              </p>
              {clickThroughRefused && (
                <p
                  role="alert"
                  className="rounded-field border border-danger/50 bg-danger/10 p-3 text-sm"
                >
                  Could not turn on click-through. Its key must be free ({clickThroughKey}); change
                  it under Key mapping, and keep the window visible.
                </p>
              )}
            </>
          )}
          {tab === 'privacy' && (
            <>
              <Switch
                label="Hide from screen share"
                hint="Other people cannot see this window in a screen share or recording."
                on={info?.contentProtection ?? true}
                onChange={onToggleContentProtection}
              />
              <p className="text-sm text-muted">
                Turn this off if you need to show this window in a screen share.
              </p>
            </>
          )}

          {tab === 'profile' && user && (
            <>
              <dl>
                <Row term="Name">{user.displayName}</Row>
                <Row term="Email">{user.email}</Row>
              </dl>
              <div>
                <button type="button" onClick={onSignOut} className="btn btn-secondary">
                  Sign out
                </button>
              </div>
            </>
          )}

          {tab === 'myrooms' && myRooms && <MyRooms {...myRooms} />}

          <Suspense fallback={<p className="text-muted">Loading…</p>}>
            {tab === 'room' && owner && (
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
            )}

            {tab === 'subtitles' && (
              <>
                <SubtitleModelSettings
                  api={window.hostbridge.subtitles}
                  subtitlesRunning={subtitlesRunning}
                />
                <SubtitleCloudSettings
                  api={window.hostbridge.subtitles}
                  subtitlesRunning={subtitlesRunning}
                />
              </>
            )}

            {tab === 'keys' && (
              <KeyMapping
                keymap={keymap.value}
                set={keymap.set}
                onChanged={keymap.onChanged}
                enabled={keymap.enabled}
                setEnabled={keymap.setEnabled}
                onEnabledChanged={keymap.onEnabledChanged}
              />
            )}
          </Suspense>

          {tab === 'about' && (
            <dl>
              <Row term="Version">{info?.version ?? '…'}</Row>
              <Row term="Updates">
                <UpdateSettings version={info?.version ?? ''} inCall={inCall} />
              </Row>
              <Row term="Platform">{info?.platform ?? '…'}</Row>
              <Row term="Hidden from screen capture">
                {info ? (info.contentProtection ? 'On' : 'Off') : '…'}
              </Row>
              <Row term="Problem report">
                <button
                  type="button"
                  onClick={() => void window.hostbridge.openLogs().catch(() => undefined)}
                  className="btn btn-secondary"
                >
                  Open logs folder
                </button>
              </Row>
            </dl>
          )}
        </div>
      </div>
    </div>
  );
}
