import type { DmStoreApi } from '../../messaging/dmStore';
import { LogOutIcon } from '../Icons';
import { DiscoverySwitch } from '../messaging/DiscoverySwitch';
import { SettingsGroup, SettingsRow } from './SettingsGroup';

/** Settings > Your account. */
export function AccountPage({
  user,
  dm,
  onSignOut,
}: {
  user: { displayName: string; email: string };
  /** Direct messages: brings the "Let others find me" switch. */
  dm: DmStoreApi | null;
  onSignOut(): void;
}) {
  return (
    <>
      <SettingsGroup title="Signed in as">
        <SettingsRow label="Name">{user.displayName}</SettingsRow>
        <SettingsRow label="Email">{user.email}</SettingsRow>
      </SettingsGroup>
      {dm && (
        <SettingsGroup title="Messages">
          <DiscoverySwitch store={dm} />
        </SettingsGroup>
      )}
      <button
        type="button"
        onClick={onSignOut}
        className="btn-secondary-glass btn-sm justify-self-start"
      >
        <LogOutIcon />
        Sign out
      </button>
    </>
  );
}
