import type { HostBridgeEnv } from '@hostbridge/shared';

/**
 * Build-time configuration of the desktop app: which environment it is built for, and where the
 * API and the LiveKit server are. The environment comes from the build mode (`--mode dev|preprod|prod`)
 * and the addresses from MAIN_VITE_* variables in `.env.<mode>` (see apps/desktop/env.example).
 * - dev: addresses default to the local services on this PC (loopback only).
 * - preprod: addresses must be given (the Tailscale ones); nothing falls back to local.
 * - prod: addresses must be given and must be https:// and wss://.
 * A missing value can therefore never point at the wrong place by accident.
 */
export interface RuntimeConfig {
  env: HostBridgeEnv;
  /** API base URL, for example https://api.example.com */
  apiUrl: string;
  /** LiveKit signaling URL (ws:// or wss://); must match the API's LIVEKIT_URL. */
  livekitUrl: string;
  /** Exact origins the page may connect to (CSP connect-src). */
  connectOrigins: string[];
}

/**
 * The environment of a build. `electron-vite dev` and a plain `build` use the modes
 * "development" and "production", which both mean dev here; only an explicit
 * `--mode preprod` or `--mode prod` selects the other two.
 */
export function resolveEnvironment(mode: string | undefined): HostBridgeEnv {
  if (mode === 'preprod' || mode === 'prod') return mode;
  if (mode === undefined || mode === 'dev' || mode === 'development' || mode === 'production') {
    return 'dev';
  }
  throw new Error(`Unknown build mode "${mode}" (use dev, preprod or prod)`);
}

export const LOCAL_API_URL = 'http://127.0.0.1:8787';
export const LOCAL_LIVEKIT_URL = 'ws://127.0.0.1:7880';

interface BuildEnv {
  /** The electron-vite mode of the build (import.meta.env.MODE). */
  MODE?: string | undefined;
  MAIN_VITE_API_URL?: string | undefined;
  MAIN_VITE_LIVEKIT_URL?: string | undefined;
}

function parse(name: string, value: string, protocols: string[]): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (!protocols.includes(url.protocol)) {
    throw new Error(`${name} must use ${protocols.join(' or ')}`);
  }
  if (url.username || url.password) throw new Error(`${name} must not contain credentials`);
  return url;
}

export function loadRuntimeConfig(env: BuildEnv): RuntimeConfig {
  const environment = resolveEnvironment(env.MODE);
  const apiValue = env.MAIN_VITE_API_URL || (environment === 'dev' ? LOCAL_API_URL : '');
  const livekitValue =
    env.MAIN_VITE_LIVEKIT_URL || (environment === 'dev' ? LOCAL_LIVEKIT_URL : '');
  if (!apiValue) throw new Error(`MAIN_VITE_API_URL is required in ${environment}`);
  if (!livekitValue) throw new Error(`MAIN_VITE_LIVEKIT_URL is required in ${environment}`);

  const secure = environment === 'prod';
  const api = parse('MAIN_VITE_API_URL', apiValue, secure ? ['https:'] : ['http:', 'https:']);
  const livekit = parse('MAIN_VITE_LIVEKIT_URL', livekitValue, secure ? ['wss:'] : ['ws:', 'wss:']);

  // LiveKit's client also calls HTTP(S) endpoints on the same host (connection checks).
  const livekitHttp = `${livekit.protocol === 'wss:' ? 'https:' : 'http:'}//${livekit.host}`;

  return {
    env: environment,
    apiUrl: api.origin,
    livekitUrl: `${livekit.protocol}//${livekit.host}`,
    connectOrigins: [...new Set([api.origin, `${livekit.protocol}//${livekit.host}`, livekitHttp])],
  };
}
