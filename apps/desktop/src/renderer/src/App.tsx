import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppConfig, AppInfo } from '@hostbridge/shared';
import { ApiError } from './api/apiClient';
import type { RoomsApi } from './api/roomsClient';
import type { AuthSessionApi } from './auth/authSession';
import { AuthForm } from './components/AuthForm';
import { CallView } from './components/CallView';
import { JoinForm } from './components/JoinForm';
import { OwnerPanel } from './components/OwnerPanel';
import { describeError } from './realtime/errorMessages';
import type { CallSessionApi } from './realtime/callSession';

const alertClass = 'mt-6 max-w-xl rounded-card border border-danger/50 bg-danger/10 p-4 text-sm';

interface AppProps {
  session: CallSessionApi;
  auth: AuthSessionApi;
  rooms: RoomsApi;
}

function describeCreateError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'You have reached your room limit. End a room and try again.';
    if (error.status === 429) return 'Too many attempts. Wait a few minutes, then try again.';
    if (error.status === 401) return 'Your sign-in has ended. Sign in again to continue.';
  }
  return 'Could not create a room. Check that the HostBridge service is running, then try again.';
}

export default function App({ session, auth, rooms }: AppProps) {
  const state = useSyncExternalStore(session.subscribe, session.getState);
  const account = useSyncExternalStore(auth.subscribe, auth.getState);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [failed, setFailed] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  /** The code of a room this person created and is in, which shows the owner controls. */
  const [ownedCode, setOwnedCode] = useState<string | null>(null);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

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
    void auth.restore();
    return () => {
      cancelled = true;
    };
  }, [auth]);

  // Closing or reloading the window must always release camera and microphone.
  useEffect(() => {
    const leave = () => void session.leave();
    window.addEventListener('beforeunload', leave);
    return () => window.removeEventListener('beforeunload', leave);
  }, [session]);

  const inCall = state.status === 'connected' || state.status === 'reconnecting';
  const connecting = state.status === 'connecting';

  // Owner controls belong to a call; they go away when the call ends for any reason.
  useEffect(() => {
    if (!inCall && !connecting) setOwnedCode(null);
  }, [inCall, connecting]);

  async function joinRoom(code: string, guestName: string) {
    if (!config) return;
    setHomeError(null);
    setRoomCode(code);
    let accessToken: string | undefined;
    if (account.status === 'signedIn') {
      accessToken = (await auth.getAccessToken()) ?? undefined;
      if (!accessToken) return; // the sign-in ended; the screen switches to sign in
    }
    void session.join({
      apiUrl: config.apiUrl,
      livekitUrl: config.livekitUrl,
      code,
      displayName: account.user?.displayName ?? guestName,
      ...(accessToken ? { accessToken } : {}),
    });
  }

  async function createRoom() {
    if (!config || creating) return;
    setCreating(true);
    setHomeError(null);
    try {
      const token = await auth.getAccessToken();
      if (!token) return;
      const room = await rooms.createRoom(token);
      setOwnedCode(room.code);
      await joinRoom(room.code, '');
    } catch (error) {
      setHomeError(describeCreateError(error));
    } finally {
      setCreating(false);
    }
  }

  async function leaveAndSignOut() {
    await session.leave();
    await auth.logout();
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-6 py-8">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-lg font-semibold tracking-tight">HostBridge</h1>
        {account.status === 'signedIn' && account.user && (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-muted">Signed in as {account.user.displayName}</span>
            <button
              type="button"
              onClick={() => void leaveAndSignOut()}
              className="btn btn-secondary"
            >
              Sign out
            </button>
          </div>
        )}
      </header>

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

      {homeError && (
        <p role="alert" className={alertClass}>
          {homeError}
        </p>
      )}

      {account.status === 'loading' ? (
        <p role="status" className="mt-8 text-muted">
          Checking your sign-in…
        </p>
      ) : inCall ? (
        <div className="grid gap-6">
          <CallView
            state={state}
            roomCode={roomCode}
            onToggleMicrophone={() => void session.toggleMicrophone()}
            onToggleCamera={() => void session.toggleCamera()}
            onLeave={() => void session.leave()}
          />
          {ownedCode !== null && ownedCode === roomCode && account.user && (
            <OwnerPanel
              code={ownedCode}
              selfIdentity={`user:${account.user.id}`}
              rooms={rooms}
              getAccessToken={auth.getAccessToken}
              onEnded={() => void session.leave()}
            />
          )}
        </div>
      ) : (
        <>
          <h2 className="mt-8 text-3xl font-semibold tracking-tight">
            {account.status === 'signedIn' ? 'Start or join a call' : 'Join a call'}
          </h2>
          <p className="mt-2 text-muted">
            {account.status === 'signedIn'
              ? 'Create a room and share its code, or enter a code you were given.'
              : 'Enter a room code as a guest, or sign in to create rooms.'}
          </p>
          {connecting && (
            <p role="status" className="pill mt-4 text-muted">
              Connecting…
            </p>
          )}

          {account.status === 'signedIn' ? (
            <>
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => void createRoom()}
                  disabled={!config || creating || connecting}
                  className="btn btn-primary"
                >
                  {creating ? 'Creating…' : 'Create room'}
                </button>
              </div>
              <JoinForm
                busy={connecting}
                disabled={!config}
                askName={false}
                onJoin={(code, name) => void joinRoom(code, name)}
              />
            </>
          ) : (
            <div className="mt-6 grid items-start gap-8 sm:grid-cols-2">
              <div>
                <h3 className="text-xl font-semibold tracking-tight">Join as a guest</h3>
                <JoinForm
                  busy={connecting}
                  disabled={!config}
                  onJoin={(code, name) => void joinRoom(code, name)}
                />
              </div>
              <AuthForm
                busy={account.busy}
                error={account.error}
                onLogin={(email, password) => void auth.login(email, password)}
                onRegister={(email, password, name) => void auth.register(email, password, name)}
              />
            </div>
          )}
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
