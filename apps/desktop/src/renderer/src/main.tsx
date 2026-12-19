import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { createRoomsApi } from './api/roomsClient';
import { createMessagingApi } from './api/messagingClient';
import { DmStore } from './messaging/dmStore';
import { sameRoomCode } from './messaging/conversations';
import { createSubtitleSender } from './messaging/subtitleSender';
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
const messagingApi = createMessagingApi(getApiUrl);
const dmRef: { current: DmStore | null } = { current: null };
const session = new CallSession({
  createRoom: createLiveKitRoom,
  fetchToken,
  // In-call messages of signed-in people are saved; the stored copy also shows in the room chat.
  storeRoomMessage: async ({ accessToken, code, text, clientId }) => {
    const result = await messagingApi.sendRoomMessage(accessToken, code, text, clientId);
    dmRef.current?.adoptRoomMessage(result);
    return result;
  },
});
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
  api: messagingApi,
  getAccessToken: auth.getAccessToken,
  refreshAccessToken: auth.refreshAccessToken,
  signOut: () => void auth.logout(),
});

dmRef.current = dm;

// Sending subtitles into the room chat (ADR-0030): live packet while connected to that room, plus
// the stored copy. Only signed-in people are given it (see App).
const subtitleSender = createSubtitleSender({
  api: messagingApi,
  getAccessToken: auth.getAccessToken,
  refreshAccessToken: auth.refreshAccessToken,
  publisherFor: (code) => {
    const connected = session.connectedCode();
    return connected !== null && sameRoomCode(connected, code)
      ? session.chat.sendSubtitleCard
        ? session.chat.sendSubtitleCard
        : null
      : null;
  },
  adopt: (result) => dm.adoptRoomMessage(result),
});

createRoot(container).render(
  <StrictMode>
    <App session={session} auth={auth} rooms={rooms} dm={dm} subtitleSender={subtitleSender} />
  </StrictMode>,
);
