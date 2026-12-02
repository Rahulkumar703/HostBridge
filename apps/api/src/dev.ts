import { serve } from '@hono/node-server';

// Local development server only. Listens on the loopback address.
// Token issuing has no rate limit yet, so this entry (and only this one) accepts that explicitly.
process.env['HOSTBRIDGE_ALLOW_UNLIMITED_TOKENS'] ??= 'dev';

// Loaded after the line above, because the app reads its configuration when it is imported.
const { default: app } = await import('./index');

const port = Number(process.env['PORT'] ?? 8787);

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`HostBridge API (dev) listening on http://127.0.0.1:${info.port}`);
});
