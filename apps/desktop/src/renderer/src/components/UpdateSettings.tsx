import type { ReactNode } from 'react';
import type { UpdateStatus } from '@hostbridge/shared';
import { AlertIcon, CheckCircleIcon, DownloadIcon, RefreshIcon } from './Icons';
import { ProgressBar } from './ui/ProgressBar';
import { useUpdateStatus } from './useUpdateStatus';

/** The text shown for each update state. Exported for tests. */
export function updateLabel(status: UpdateStatus, version: string): string {
  switch (status.state) {
    case 'disabled':
      return 'Updates are off in this run.';
    case 'idle':
      return `Version ${version}`;
    case 'checking':
      return 'Checking for updates…';
    case 'up_to_date':
      return `Up to date (version ${version}).`;
    case 'available':
      return `Version ${status.version} is available.`;
    case 'downloading':
      return `Downloading version ${status.version}… ${Math.round(status.percent)}%`;
    case 'downloaded':
      return `Version ${status.version} is ready. It also installs when you close HostBridge.`;
    case 'error':
      return status.message;
  }
}

function StatusIcon({ status }: { status: UpdateStatus }): ReactNode {
  switch (status.state) {
    case 'checking':
      return <RefreshIcon />;
    case 'available':
    case 'downloading':
      return <DownloadIcon />;
    case 'downloaded':
    case 'up_to_date':
      return <CheckCircleIcon />;
    case 'error':
      return <AlertIcon />;
    default:
      return null;
  }
}

/**
 * Settings > About: check for a new version, download it, and restart to install. Nothing happens
 * without a click, and Restart is off during a call so an update can never end one.
 */
export function UpdateSettings({ version, inCall }: { version: string; inCall: boolean }) {
  const [status, setStatus] = useUpdateStatus();
  const run = (call: () => Promise<UpdateStatus>): void =>
    void call()
      .then(setStatus)
      .catch(() => undefined);
  const updates = window.hostbridge.updates;
  const busy = status.state === 'checking' || status.state === 'downloading';
  const checkedAt =
    status.state === 'up_to_date'
      ? new Date(status.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      : null;

  return (
    <div className="glass flex w-80 max-w-full flex-col gap-2 rounded-card p-3 text-left short:p-2.5">
      <div className="flex items-start gap-3">
        <span
          className={`mt-0.5 shrink-0 ${status.state === 'error' ? 'text-danger' : 'text-accent'}`}
        >
          <StatusIcon status={status} />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span role="status" aria-live="polite" className="text-sm">
            {status.state === 'error' ? 'The update did not finish.' : updateLabel(status, version)}
          </span>
          {checkedAt && <span className="text-xs text-muted">Checked at {checkedAt}</span>}
        </div>
      </div>
      {status.state === 'checking' && <ProgressBar label="Checking for updates" />}
      {status.state === 'downloading' && (
        <ProgressBar label={`Downloading version ${status.version}`} percent={status.percent} />
      )}
      {status.state === 'error' && (
        <p role="alert" className="alert-glass px-3 py-2 text-xs">
          Could not update. Check your connection and try again.
        </p>
      )}
      {status.state !== 'disabled' && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {status.state === 'available' ? (
            <button type="button" className="btn btn-primary" onClick={() => run(updates.download)}>
              Download version {status.version}
            </button>
          ) : status.state === 'downloaded' ? (
            <>
              {inCall && <span className="text-xs text-muted">Leave the call first.</span>}
              <button
                type="button"
                className="btn btn-primary"
                disabled={inCall}
                onClick={() => void updates.install()}
              >
                Restart and update
              </button>
            </>
          ) : status.state === 'error' ? (
            <button type="button" className="btn btn-primary" onClick={() => run(updates.check)}>
              Try again
            </button>
          ) : (
            <button
              type="button"
              className="btn-secondary-glass"
              disabled={busy}
              onClick={() => run(updates.check)}
            >
              Check for updates
            </button>
          )}
        </div>
      )}
    </div>
  );
}
