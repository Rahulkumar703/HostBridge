import { useEffect, useState } from 'react';
import type { AppInfo } from '@hostbridge/shared';

export default function App() {
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.hostbridge
      .getAppInfo()
      .then((result) => {
        if (!cancelled) setInfo(result);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <main className="min-h-screen bg-slate-950 p-8 text-slate-100">
      <h1 className="text-2xl font-semibold">HostBridge</h1>
      <p className="mt-1 text-slate-400">Foundation build. Calls are not available yet.</p>

      {failed && (
        <p role="alert" className="mt-6 text-red-300">
          Could not read app information.
        </p>
      )}

      {info && (
        <dl className="mt-6 grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2">
          <dt className="text-slate-400">Version</dt>
          <dd>{info.version}</dd>
          <dt className="text-slate-400">Platform</dt>
          <dd>{info.platform}</dd>
          <dt className="text-slate-400">Hidden from screen capture</dt>
          <dd>{info.contentProtection ? 'On' : 'Off'}</dd>
        </dl>
      )}
    </main>
  );
}
