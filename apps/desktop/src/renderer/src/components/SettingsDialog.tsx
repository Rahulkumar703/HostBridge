import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps } from 'react';
import type {
  AppInfo,
  KeyEnabled,
  Keymap,
  KeymapAction,
  SetShortcutResult,
} from '@hostbridge/shared';
import type { RoomsApi } from '../api/roomsClient';
import { bridgeBrowser } from '../hooks/useBrowser';
import type { FloatsController } from '../hooks/useFloats';
import type { DmStoreApi } from '../messaging/dmStore';
import type { CallState } from '../realtime/types';
import { BackIcon } from './Icons';
import { MyRooms } from './MyRooms';
import { ServerSettings } from './ServerSettings';
import { AboutPage } from './settings/AboutPage';
import { AccountPage } from './settings/AccountPage';
import { AlertsPage } from './settings/AlertsPage';
import { BrowserPage } from './settings/BrowserPage';
import {
  SETTINGS_TITLES,
  SettingsHome,
  settingsTileId,
  type SettingsPage,
} from './settings/SettingsHome';
import { SoundPage, type DevicesApi } from './settings/SoundPage';
import { WindowPage } from './settings/WindowPage';
import { SettingsPageSkeleton } from './skeletons/SettingsSkeletons';
import { Dialog, DialogClose } from './ui/Dialog';

const KeyMapping = lazy(() =>
  import('./KeyMapping').then((module) => ({ default: module.KeyMapping })),
);
const SubtitlesPage = lazy(() =>
  import('./settings/SubtitlesPage').then((module) => ({ default: module.SubtitlesPage })),
);

/** Where Settings opens: the tiles, or straight on one page. */
export type SettingsTarget = 'home' | SettingsPage;

interface SettingsDialogProps {
  /** Direct messages: brings the "Let others find me" switch. */
  dm: DmStoreApi | null;
  state: CallState;
  inCall: boolean;
  user: { displayName: string; email: string } | null;
  info: AppInfo | null;
  updateReady: boolean;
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
  devices: DevicesApi;
  initialPage?: SettingsTarget;
  /** Subtitles are on in the call: the model cannot be removed now. */
  subtitlesRunning?: boolean;
  /** The browser and the captions in windows of their own (ADR-0039). */
  floats: Pick<FloatsController, 'prefs' | 'set'>;
  /** Everything the Window & privacy page changes. */
  windowOptions: Omit<ComponentProps<typeof WindowPage>, 'info'>;
  onSignOut(): void;
  onClose(): void;
}

/** One place for everything that is not the call itself: tiles first, then one page at a time. */
export function SettingsDialog({
  dm,
  state,
  inCall,
  user,
  info,
  updateReady,
  myRooms,
  keymap,
  devices,
  initialPage = 'home',
  subtitlesRunning = false,
  floats,
  windowOptions,
  onSignOut,
  onClose,
}: SettingsDialogProps) {
  const [page, setPage] = useState<SettingsTarget>(initialPage);
  const [browser] = useState(bridgeBrowser);
  const backRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // The keyboard goes on where the person is: Back on a page, the tile they came from at home.
  const shown = useRef(page);
  useEffect(() => {
    const before = shown.current;
    if (before === page) return;
    shown.current = page;
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    if (page !== 'home') backRef.current?.focus();
    else if (before !== 'home') document.getElementById(settingsTileId(before))?.focus();
  }, [page]);

  return (
    // A click on the dimmed area outside the card closes Settings, like Escape.
    <Dialog bare size="lg" title="Settings" backdropClose onClose={onClose}>
      <div className="flex h-[min(36rem,calc(100dvh-4.5rem))] w-full min-w-0 flex-col">
        <header className="flex shrink-0 items-center gap-3 px-6 pt-5 pb-3 short:px-4 short:pt-3 short:pb-2">
          {page !== 'home' && (
            <button
              ref={backRef}
              type="button"
              onClick={() => setPage('home')}
              aria-label="Back to all settings"
              title="Back to all settings"
              className="ctl-glass h-10 w-10 shrink-0"
            >
              <BackIcon />
            </button>
          )}
          <h2 className="min-w-0 flex-1 truncate text-2xl font-semibold tracking-tight short:text-xl">
            {page === 'home' ? 'Settings' : SETTINGS_TITLES[page]}
          </h2>
          {page === 'home' && user && (
            <button
              type="button"
              id={settingsTileId('account')}
              onClick={() => setPage('account')}
              title="Your account"
              className="btn-secondary-glass btn-sm max-w-[45%] min-w-0 !pl-1.5"
            >
              <span
                aria-hidden
                className="gold-glass grid size-7 shrink-0 place-items-center rounded-full text-accent-ink"
              >
                {user.displayName.slice(0, 1).toUpperCase()}
              </span>
              <span className="truncate">{user.displayName}</span>
              <span className="sr-only">, your account</span>
            </button>
          )}
          <DialogClose onClose={onClose} />
        </header>

        <div
          ref={scrollRef}
          data-testid="settings-page"
          className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-5 overflow-x-hidden overflow-y-auto px-6 pt-1 pb-6 short:gap-3 short:px-4 short:pb-4 [scrollbar-width:none]"
        >
          {page === 'home' && (
            <SettingsHome
              hidden={[
                ...(browser ? [] : (['browser'] as const)),
                ...(myRooms ? [] : (['rooms'] as const)),
              ]}
              updateReady={updateReady}
              onOpen={setPage}
            />
          )}
          {page === 'account' && user && <AccountPage user={user} dm={dm} onSignOut={onSignOut} />}
          {page === 'sound' && <SoundPage devices={devices} selected={state.selectedDevices} />}
          {page === 'browser' && browser && <BrowserPage browser={browser} />}
          {page === 'window' && <WindowPage info={info} {...windowOptions} />}
          {page === 'alerts' && <AlertsPage />}
          {page === 'server' && <ServerSettings api={window.hostbridge} />}
          {page === 'about' && <AboutPage info={info} inCall={inCall} />}
          <Suspense fallback={<SettingsPageSkeleton label="Loading" />}>
            {page === 'subtitles' && (
              <SubtitlesPage subtitlesRunning={subtitlesRunning} floats={floats} />
            )}
            {page === 'keys' && (
              <KeyMapping
                keymap={keymap.value}
                set={keymap.set}
                onChanged={keymap.onChanged}
                enabled={keymap.enabled}
                setEnabled={keymap.setEnabled}
                onEnabledChanged={keymap.onEnabledChanged}
              />
            )}
            {page === 'rooms' && myRooms && <MyRooms {...myRooms} />}
          </Suspense>
        </div>
      </div>
    </Dialog>
  );
}
