/**
 * Build-time configuration of the desktop app: where the API and the LiveKit server are.
 * Values come from MAIN_VITE_* variables at build time. Without them the app uses the local
 * development services on this PC (loopback only), so a missing value can never point at
 * the internet by accident.
 */
export interface RuntimeConfig {
  /** API base URL, for example https://api.example.com */
  apiUrl: string;
  /** LiveKit signaling URL (ws:// or wss://); must match the API's LIVEKIT_URL. */
  livekitUrl: string;
  /** Exact origins the page may connect to (CSP connect-src). */
  connectOrigins: string[];
}

export const LOCAL_API_URL = 'http://127.0.0.1:8787';
export const LOCAL_LIVEKIT_URL = 'ws://127.0.0.1:7880';

interface BuildEnv {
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
  const api = parse('MAIN_VITE_API_URL', env.MAIN_VITE_API_URL || LOCAL_API_URL, [
    'http:',
    'https:',
  ]);
  const livekit = parse('MAIN_VITE_LIVEKIT_URL', env.MAIN_VITE_LIVEKIT_URL || LOCAL_LIVEKIT_URL, [
    'ws:',
    'wss:',
  ]);

  // LiveKit's client also calls HTTP(S) endpoints on the same host (connection checks).
  const livekitHttp = `${livekit.protocol === 'wss:' ? 'https:' : 'http:'}//${livekit.host}`;

  return {
    apiUrl: api.origin,
    livekitUrl: `${livekit.protocol}//${livekit.host}`,
    connectOrigins: [...new Set([api.origin, `${livekit.protocol}//${livekit.host}`, livekitHttp])],
  };
}
