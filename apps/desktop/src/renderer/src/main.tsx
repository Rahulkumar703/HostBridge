import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { CallSession } from './realtime/callSession';
import { createLiveKitRoom } from './realtime/livekitRoom';
import { fetchToken } from './realtime/tokenClient';
import './index.css';

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

// The real wiring: LiveKit for media, the HostBridge API for tokens.
const session = new CallSession({ createRoom: createLiveKitRoom, fetchToken });

createRoot(container).render(
  <StrictMode>
    <App session={session} />
  </StrictMode>,
);
