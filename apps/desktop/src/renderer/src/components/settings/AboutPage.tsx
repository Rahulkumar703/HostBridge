import type { AppInfo } from '@hostbridge/shared';
import { ExternalLinkIcon } from '../Icons';
import { UpdateSettings } from '../UpdateSettings';
import { SettingsGroup, SettingsRow } from './SettingsGroup';

const PLATFORMS: Readonly<Record<string, string>> = {
  win32: 'Windows',
  darwin: 'macOS',
  linux: 'Linux',
};

/** Settings > About & updates. */
export function AboutPage({ info, inCall }: { info: AppInfo | null; inCall: boolean }) {
  return (
    <>
      <UpdateSettings version={info?.version ?? ''} inCall={inCall} />
      <SettingsGroup title="HostBridge">
        <SettingsRow label="Version">{info?.version ?? '…'}</SettingsRow>
        <SettingsRow label="System">
          {info ? (PLATFORMS[info.platform] ?? info.platform) : '…'}
        </SettingsRow>
        <SettingsRow label="Something went wrong?">
          <button
            type="button"
            onClick={() => void window.hostbridge.openLogs().catch(() => undefined)}
            className="btn-secondary-glass btn-sm"
          >
            <ExternalLinkIcon />
            Open logs folder
          </button>
        </SettingsRow>
      </SettingsGroup>
    </>
  );
}
