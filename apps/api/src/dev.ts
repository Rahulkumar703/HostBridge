import { serve } from '@hono/node-server';

// Local development server only. Listens on the loopback address unless API_HOST is set
// (for a private-network test, for example 0.0.0.0 behind a firewall that allows Tailscale only).
import app from './index';

const port = Number(process.env['PORT'] ?? 8787);
const hostname = process.env['API_HOST'] || '127.0.0.1';

serve({ fetch: app.fetch, port, hostname }, (info) => {
  console.log(`HostBridge API (dev) listening on http://${hostname}:${info.port}`);
  // Settings that explain most problems (never secrets).
  console.log(
    `environment ${process.env['HOSTBRIDGE_ENV'] ?? 'dev'}; log level ${process.env['LOG_LEVEL'] ?? 'info'}; livekit ${process.env['LIVEKIT_URL'] ?? 'ws://127.0.0.1:7880'}` +
      (process.env['LIVEKIT_INTERNAL_URL']
        ? ` (API uses ${process.env['LIVEKIT_INTERNAL_URL']})`
        : ''),
  );
});
