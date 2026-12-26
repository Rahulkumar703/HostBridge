import type { ReactNode } from 'react';
import {
  BellIcon,
  CaptionsIcon,
  CloudIcon,
  GlobeIcon,
  InfoIcon,
  KeyboardIcon,
  MicIcon,
  UsersIcon,
  WindowIcon,
} from '../Icons';

/** The pages behind the tiles. `account` is opened from the name at the top. */
export type SettingsPage =
  | 'account'
  | 'sound'
  | 'subtitles'
  | 'browser'
  | 'window'
  | 'alerts'
  | 'rooms'
  | 'keys'
  | 'server'
  | 'about';

export const SETTINGS_TITLES: Record<SettingsPage, string> = {
  account: 'Your account',
  sound: 'Sound & video',
  subtitles: 'Subtitles',
  browser: 'ChatGPT & browser',
  window: 'Window & privacy',
  alerts: 'Alerts & sounds',
  rooms: 'My rooms',
  keys: 'Keyboard shortcuts',
  server: 'Server',
  about: 'About & updates',
};

const TILES: ReadonlyArray<{ id: SettingsPage; hint: string; icon: ReactNode }> = [
  { id: 'sound', hint: 'Microphone, speaker, camera', icon: <MicIcon /> },
  { id: 'subtitles', hint: 'Whose voice, speech engine', icon: <CaptionsIcon /> },
  { id: 'browser', hint: 'Send subtitles, clear data', icon: <GlobeIcon /> },
  { id: 'window', hint: 'Hide from sharing, stay on top', icon: <WindowIcon /> },
  { id: 'alerts', hint: 'Call popup, ringing, beeps', icon: <BellIcon /> },
  { id: 'rooms', hint: 'Rooms you made', icon: <UsersIcon /> },
  { id: 'keys', hint: 'See and change the keys', icon: <KeyboardIcon /> },
  { id: 'server', hint: 'Where calls connect', icon: <CloudIcon /> },
  { id: 'about', hint: 'Version, problem report', icon: <InfoIcon /> },
];

export const settingsTileId = (id: SettingsPage) => `settings-tile-${id}`;

/** The first settings screen: one tile for each kind of setting. */
export function SettingsHome({
  hidden,
  updateReady,
  onOpen,
}: {
  /** Pages that make no sense now (My rooms for a guest, the browser without its bridge). */
  hidden: readonly SettingsPage[];
  updateReady: boolean;
  onOpen(page: SettingsPage): void;
}) {
  return (
    <ul
      aria-label="Settings pages"
      className="grid grid-cols-2 gap-3 min-[600px]:grid-cols-3 short:gap-2"
    >
      {TILES.filter((tile) => !hidden.includes(tile.id)).map((tile) => {
        const fresh = tile.id === 'about' && updateReady;
        return (
          <li key={tile.id} className="grid min-w-0">
            <button
              type="button"
              id={settingsTileId(tile.id)}
              onClick={() => onOpen(tile.id)}
              className="row-glass grid min-w-0 content-start gap-2 rounded-card p-4 text-left transition short:grid-cols-[auto_minmax(0,1fr)] short:items-center hover:border-accent/50 focus-visible:outline-2 focus-visible:outline-accent short:content-center short:gap-2 short:p-2.5"
            >
              <span
                aria-hidden
                className="grid size-10 place-items-center rounded-full bg-white/10 text-accent short:size-8 [&_svg]:size-5"
              >
                {tile.icon}
              </span>
              <span className="grid min-w-0 gap-0.5">
                <span className="font-semibold short:text-sm">{SETTINGS_TITLES[tile.id]}</span>
                <span
                  className={`text-sm short:line-clamp-2 short:text-xs ${fresh ? 'text-accent' : 'text-muted'}`}
                >
                  {fresh ? 'An update is ready' : tile.hint}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
