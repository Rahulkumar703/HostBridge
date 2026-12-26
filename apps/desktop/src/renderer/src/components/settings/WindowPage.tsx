import { useEffect, useState } from 'react';
import type { AppInfo } from '@hostbridge/shared';
import { getGlass, setGlass } from '../../hooks/useGlass';
import { Toggle } from '../ui/Toggle';
import { SettingsGroup } from './SettingsGroup';

/** Settings > Window & privacy. */
export function WindowPage({
  info,
  onToggleContentProtection,
  onChangeOpacity,
  onToggleClickThrough,
  clickThroughRefused,
  clickThroughKey,
}: {
  info: AppInfo | null;
  onToggleContentProtection(): void;
  /** Window opacity, 0.3 to 1. Called on every slider move. */
  onChangeOpacity(opacity: number): void;
  /** Click-through on or off (mouse clicks go to the window behind). */
  onToggleClickThrough(on: boolean): void;
  /** Turning it on was refused (its key is not available, or the window is hidden). */
  clickThroughRefused: boolean;
  /** Display text of the key that turns click-through off, for example "Ctrl + Alt + T". */
  clickThroughKey: string;
}) {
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
  const [plain, setPlain] = useState(getGlass() === 'off');
  const solid = Math.round((info?.opacity ?? 1) * 100);

  return (
    <>
      <SettingsGroup title="Privacy">
        <Toggle
          label="Hide from screen share"
          description="Other people cannot see this window in a screen share or recording."
          checked={info?.contentProtection ?? true}
          onChange={onToggleContentProtection}
        />
      </SettingsGroup>
      <SettingsGroup title="Window">
        <Toggle
          label="Always on top"
          description="Keeps HostBridge above other windows."
          checked={alwaysOnTop ?? true}
          onChange={(on) =>
            void window.hostbridge
              .setAlwaysOnTop(on)
              .then(setAlwaysOnTop)
              .catch(() => undefined)
          }
        />
        <div className="grid gap-2 py-3 short:py-2">
          <div className="flex items-center justify-between gap-4">
            <label htmlFor="window-opacity" className="font-medium">
              See through the window
            </label>
            <span className="text-sm text-muted tabular-nums">{solid}% solid</span>
          </div>
          <input
            id="window-opacity"
            type="range"
            min={30}
            max={100}
            step={5}
            value={solid}
            disabled={!info}
            onChange={(event) => onChangeOpacity(Number(event.target.value) / 100)}
            className="w-full accent-accent"
          />
        </div>
        <Toggle
          label="Click through the window"
          description={`The mouse uses the window behind, and Settings closes. Turn it off with ${clickThroughKey}, or start HostBridge again.`}
          checked={info?.clickThrough ?? false}
          onChange={onToggleClickThrough}
        />
        <Toggle
          label="Plain panels"
          description="Solid panels instead of frosted glass. Easier to read."
          checked={plain}
          onChange={(on) => {
            setGlass(on ? 'off' : 'on');
            setPlain(on);
          }}
        />
      </SettingsGroup>
      {clickThroughRefused && (
        <p role="alert" className="alert-glass p-3 text-sm">
          Could not turn on click through. Its key ({clickThroughKey}) must be free; change it under
          Keyboard shortcuts, and keep the window visible.
        </p>
      )}
    </>
  );
}
