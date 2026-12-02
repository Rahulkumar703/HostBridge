import { Hono } from 'hono';
import { healthResponseSchema } from '@hostbridge/shared';

// Default export of the app: this is what Vercel (and any other host) runs.
// Keep this file free of Node-only code so the API stays portable (ADR-0010).
const app = new Hono();

app.get('/health', (c) => c.json(healthResponseSchema.parse({ status: 'ok' })));

export default app;
