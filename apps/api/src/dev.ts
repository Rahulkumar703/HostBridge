import { serve } from '@hono/node-server';
import app from './index';

// Local development server only. Listens on the loopback address.
const port = Number(process.env['PORT'] ?? 8787);

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`HostBridge API (dev) listening on http://127.0.0.1:${info.port}`);
});
