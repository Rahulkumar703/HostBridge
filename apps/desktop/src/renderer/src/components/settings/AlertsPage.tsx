import { setAlerts, useAlerts } from '../../messaging/alertPrefs';
import { playRinging } from '../../realtime/appSounds';
import { Toggle } from '../ui/Toggle';
import { SettingsGroup } from './SettingsGroup';

const NEEDS_POPUP = 'Turn on Incoming call popup first.';

/** Settings > Call alerts (ADR-0029). */
export function AlertsPage() {
  const alerts = useAlerts();
  return (
    <div className="grid gap-4">
      <SettingsGroup title="When someone calls you">
        <Toggle
          label="Incoming call popup"
          description="Shows who is calling. Off keeps HostBridge quiet."
          checked={alerts.popup}
          onChange={(popup) => setAlerts({ popup })}
        />
        <Toggle
          label="Desktop notifications"
          description={
            alerts.popup
              ? 'A Windows notice with the caller name while the window is hidden. No sound.'
              : NEEDS_POPUP
          }
          checked={alerts.notifications}
          disabled={!alerts.popup}
          onChange={(notifications) => {
            setAlerts({ notifications });
            if (notifications && typeof Notification !== 'undefined') {
              void Promise.resolve(Notification.requestPermission()).catch(() => undefined);
            }
          }}
        />
        <Toggle
          label="Check for calls while hidden"
          description={
            alerts.popup ? 'Uses a little network and CPU while the window is hidden.' : NEEDS_POPUP
          }
          checked={alerts.hiddenCheck}
          disabled={!alerts.popup}
          onChange={(hiddenCheck) => setAlerts({ hiddenCheck })}
        />
      </SettingsGroup>
      <SettingsGroup title="Sounds">
        <Toggle
          label="App sounds"
          description="Rings for calls, and a soft beep when the connection is lost or back. Only you hear them."
          checked={alerts.sounds}
          onChange={(sounds) => {
            setAlerts({ sounds });
            if (sounds) playRinging(); // so you know how it sounds
          }}
        />
      </SettingsGroup>
    </div>
  );
}
