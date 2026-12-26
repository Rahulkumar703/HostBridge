import { serve } from '@hono/node-server';

// The API as a server of its own: local development and the Docker services. Listens on the
// loopback address unless API_HOST is set (for a private-network test, for example 0.0.0.0 behind a
// firewall that allows Tailscale only).
import { loadConfig } from './config';
import { applyMigrations } from './db/migrate';
import app from './index';

const port = Number(process.env['PORT'] ?? 8787);
const hostname = process.env['API_HOST'] || '127.0.0.1';

// The tables come first (ADR-0038). Without them every request fails while /health says "ok", so a
// failure stops the start: the app then shows the server as offline, and Docker tries again.
try {
  await applyMigrations(loadConfig().databaseUrl);
  console.log('Database tables are up to date');
} catch (error) {
  // Drizzle wraps the database's own words; a refused connection has a code but no message.
  const cause = (error as Error).cause ?? error;
  const { message, code } = cause as { message?: string; code?: string };
  console.error(
    `The database tables could not be created or updated, so the API did not start: ${message || code || 'unknown error'}`,
  );
  process.exit(1);
}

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
