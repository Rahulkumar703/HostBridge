import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppConfig, AppInfo } from '@hostbridge/shared';
import { CallView } from './components/CallView';
import { JoinForm } from './components/JoinForm';
import { describeError } from './realtime/errorMessages';
import type { CallSessionApi } from './realtime/callSession';

const alertClass = 'mt-6 max-w-xl rounded-card border border-danger/50 bg-danger/10 p-4 text-sm';

export default function App({ session }: { session: CallSessionApi }) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [roomCode, setRoomCode] = useState('');

  useEffect(() => {
    let cancelled = false;
    window.hostbridge
      .getConfig()
      .then((result) => {
        if (!cancelled) setConfig(result);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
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

  // Closing or reloading the window must always release camera and microphone.
  useEffect(() => {
    const leave = () => void session.leave();
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [session]);

  const inCall = state.status === 'connected' || state.status === 'reconnecting';
  const connecting = state.status === 'connecting';

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-6 py-8">
      <h1 className="text-lg font-semibold tracking-tight">HostBridge</h1>

      {failed && (
        <p role="alert" className={alertClass}>
          Could not read app information.
        </p>
      )}

      {state.error && (
        <p role="alert" className={alertClass}>
          {describeError(state.error)}
        </p>
      )}

      {inCall ? (
        <CallView
          state={state}
          roomCode={roomCode}
          onToggleMicrophone={() => void session.toggleMicrophone()}
          onToggleCamera={() => void session.toggleCamera()}
          onLeave={() => void session.leave()}
        />
      ) : (
        <>
          <h2 className="mt-8 text-3xl font-semibold tracking-tight">Join a call</h2>
          <p className="mt-2 text-muted">Enter a room code, or start a new room.</p>
          {connecting && (
            <p role="status" className="pill mt-4 text-muted">
              Connecting…
            </p>
          )}
          <JoinForm
            busy={connecting}
            disabled={!config}
            onJoin={(code, displayName) => {
              if (!config) return;
              setRoomCode(code);
              void session.join({
                apiUrl: config.apiUrl,
                livekitUrl: config.livekitUrl,
                code,
                displayName,
              });
            }}
          />
        </>
      )}

      {info && (
        <dl className="mt-12 grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted">Version</dt>
          <dd>{info.version}</dd>
          <dt className="text-muted">Platform</dt>
          <dd>{info.platform}</dd>
          <dt className="text-muted">Hidden from screen capture</dt>
          <dd>{info.contentProtection ? 'On' : 'Off'}</dd>
        </dl>
      )}
    </main>
  );
}
