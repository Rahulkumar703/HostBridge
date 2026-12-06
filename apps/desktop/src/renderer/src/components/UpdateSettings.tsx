import { useEffect, useState } from 'react';
import type { UpdateStatus } from '@hostbridge/shared';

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

/**
 * Settings > About: check for a new version, download it, and restart to install. Nothing happens
 * without a click, and Restart is off during a call so an update can never end one.
 */
export function UpdateSettings({ version, inCall }: { version: string; inCall: boolean }) {
  const [status, setStatus] = useState<UpdateStatus>({ state: 'idle' });

  useEffect(() => {
    let alive = true;
    void window.hostbridge.updates
      .getStatus()
      .then((s) => alive && setStatus(s))
      .catch(() => undefined);
    const off = window.hostbridge.updates.onStatus((s) => alive && setStatus(s));
    return () => {
      alive = false;
      off();
    };
  }, []);

  const run = (call: () => Promise<UpdateStatus>): void =>
    void call()
      .then(setStatus)
      .catch(() => undefined);
  const updates = window.hostbridge.updates;
  const busy = status.state === 'checking' || status.state === 'downloading';

  return (
    <div className="flex flex-col items-end gap-2 text-right">
      <span role="status" aria-live="polite" className="text-sm">
        {updateLabel(status, version)}
      </span>
      {status.state === 'available' ? (
        <button type="button" className="btn btn-primary" onClick={() => run(updates.download)}>
          Download update
        </button>
      ) : status.state === 'downloaded' ? (
        <>
          <button
            type="button"
            className="btn btn-primary"
            disabled={inCall}
            onClick={() => void updates.install()}
          >
            Restart and update
          </button>
          {inCall && <span className="text-xs text-muted">Leave the call first.</span>}
        </>
      ) : status.state !== 'disabled' ? (
        <button
          type="button"
          className="btn-secondary-glass"
          disabled={busy}
          onClick={() => run(updates.check)}
        >
          Check for updates
        </button>
      ) : null}
    </div>
  );
}
