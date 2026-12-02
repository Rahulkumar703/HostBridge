import { createApp } from './app';
import { loadConfig } from './config';
import { createDatabase } from './db/client';
import { createLiveKitGateway } from './livekit-gateway';
import { createLogger } from './logger';

// Default export of the app: this is what Vercel (and any other host) runs.
// Configuration comes from environment variables and is validated at start (fail fast).
const config = loadConfig();
const { db } = createDatabase(config.databaseUrl);
export default createApp(config, {
  db,
  logger: createLogger(config.logLevel),
  livekit: createLiveKitGateway(config),
});
