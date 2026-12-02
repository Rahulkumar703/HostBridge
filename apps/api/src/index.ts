import { createApp } from './app';
import { loadConfig } from './config';

// Default export of the app: this is what Vercel (and any other host) runs.
// Configuration comes from environment variables and is validated at start (fail fast).
export default createApp(loadConfig());
