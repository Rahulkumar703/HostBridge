import { useEffect, useState } from 'react';
import type { AppInfo } from '@hostbridge/shared';
import { Toggle } from '../ui/Toggle';
import { OpacitySlider } from './OpacitySlider';
import { SettingsGroup } from './SettingsGroup';

/** Settings > Window & privacy. */
export function WindowPage({
  info,
  onToggleContentProtection,
  onChangeOpacity,
  onToggleClickThrough,
  clickThroughRefused,
  clickThroughKey,
  both = false,
  plainPanels,
  onPlainPanels,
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
  /** The browser is in its own window: these act on both. */
  both?: boolean;
  /** Solid panels in every window; main keeps it. */
  plainPanels: boolean;
  onPlainPanels(on: boolean): void;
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

  return (
    <>
      <SettingsGroup title="Privacy">
        <Toggle
          label="Hide from screen share"
          description="Others cannot see any HostBridge window in a screen share or recording."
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
        <OpacitySlider
          id="window-opacity"
          label={both ? 'See through both windows' : 'See through the window'}
          value={info?.opacity ?? 1}
          disabled={!info}
          onChange={onChangeOpacity}
        />
        <Toggle
          label={both ? 'Click through both windows' : 'Click through the window'}
          description={`Clicks go to ${both ? 'what is' : 'the window'} behind. Turn it off with ${clickThroughKey}.`}
          checked={info?.clickThrough ?? false}
          onChange={onToggleClickThrough}
        />
        <Toggle
          label="Plain panels"
          description="Solid instead of frosted glass. Easier to read."
          checked={plainPanels}
          onChange={onPlainPanels}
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
