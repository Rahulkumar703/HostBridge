import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { createRoomsApi } from './api/roomsClient';
import { createMessagingApi } from './api/messagingClient';
import { DmStore } from './messaging/dmStore';
import { AuthSession } from './auth/authSession';
import { CallSession } from './realtime/callSession';
import { createLiveKitRoom } from './realtime/livekitRoom';
import { fetchToken } from './realtime/tokenClient';
import { getGlass, setGlass } from './hooks/useGlass';
import './index.css';

setGlass(getGlass());

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

// The API address comes from the main process once and is reused.
let apiUrl: Promise<string> | null = null;
const getApiUrl = () => (apiUrl ??= window.hostbridge.getConfig().then((config) => config.apiUrl));

// The real wiring: LiveKit for media, the HostBridge API for tokens, accounts and rooms. The
// refresh token is kept encrypted by the main process; the access token only in memory.
const session = new CallSession({ createRoom: createLiveKitRoom, fetchToken });
const auth = new AuthSession({
  store: {
    login: (email, password) => window.hostbridge.login(email, password),
    register: (email, password, name) => window.hostbridge.register(email, password, name),
    refresh: () => window.hostbridge.refreshSession(),
    clear: () => window.hostbridge.clearRefreshToken(),
  },
});
const rooms = createRoomsApi(getApiUrl);
const dm = new DmStore({
  api: createMessagingApi(getApiUrl),
  getAccessToken: auth.getAccessToken,
  refreshAccessToken: auth.refreshAccessToken,
  signOut: () => void auth.logout(),
});

createRoot(container).render(
  <StrictMode>
    <App session={session} auth={auth} rooms={rooms} dm={dm} />
  </StrictMode>,
);
