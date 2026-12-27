import { setAlerts, useAlerts } from '../../messaging/alertPrefs';
import { playRinging } from '../../realtime/appSounds';
import { Toggle } from '../ui/Toggle';
import { SettingsGroup } from './SettingsGroup';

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
        {/* One choice: the notice and the check that finds the call work only together. */}
        {alerts.popup && (
          <Toggle
            label="Also when HostBridge is hidden"
            description="A Windows notice with the caller's name. Uses a little network and CPU."
            checked={alerts.hiddenCheck}
            onChange={(on) => {
              setAlerts({ hiddenCheck: on, notifications: on });
              if (on && typeof Notification !== 'undefined') {
                void Promise.resolve(Notification.requestPermission()).catch(() => undefined);
              }
            }}
          />
        )}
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
