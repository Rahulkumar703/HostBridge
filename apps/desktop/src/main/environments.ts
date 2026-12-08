// Type-only imports: electron.vite.config.ts loads this file in plain Node, where the TypeScript
// source of @hostbridge/shared cannot be imported as a value.
import type { EnvironmentSelection, HostBridgeEnv } from '@hostbridge/shared';

/** The environment ids, in list order (typed by the shared HostBridgeEnv, so drift fails typecheck). */
export const ENVIRONMENT_IDS: readonly HostBridgeEnv[] = ['dev', 'preprod', 'prod'];

export const LOCAL_API_URL = 'http://127.0.0.1:8787';
export const LOCAL_LIVEKIT_URL = 'ws://127.0.0.1:7880';

export function parse(name: string, value: string, protocols: string[]): URL {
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

export const DEFAULT_API_PORT = 8787;
export const DEFAULT_LIVEKIT_PORT = 7880;

/**
 * The API and LiveKit addresses derived from an address the user typed ("100.64.0.5" or
 * "100.64.0.5:8787"). Plain http and ws: the typed address is for a PC on a private network
 * (Tailscale), never for the https-only prod build. Throws if the address is not valid.
 */
export function customUrls(address: string): { apiUrl: string; livekitUrl: string } {
  const match = /^([A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?)(?::(\d{1,5}))?$/.exec(address.trim());
  if (!match) throw new Error('The server address is not valid');
  const port = match[3] === undefined ? DEFAULT_API_PORT : Number(match[3]);
  if (port < 1 || port > 65535) throw new Error('The server address is not valid');
  const hostName = match[1] as string;
  return {
    apiUrl: `http://${hostName}:${port}`,
    livekitUrl: `ws://${hostName}:${DEFAULT_LIVEKIT_PORT}`,
  };
}

/**
 * The fixed list of API and LiveKit addresses of all environments (ADR-0020). It is built when the
 * app is built (electron-vite.config.ts) and baked into the main bundle: addresses only, no secrets.
 * A null address means "Not set": it is shown, but cannot be chosen.
 */
export interface BakedEnvironment {
  id: HostBridgeEnv;
  apiUrl: string | null;
  livekitUrl: string | null;
}

/** The raw MAIN_VITE_* values read from one environment's env file (may be missing or empty). */
export interface RawEnvironmentValues {
  api?: string | undefined;
  livekit?: string | undefined;
}

/**
 * Validates the raw values of every environment with the same rules the app applies at startup
 * (prod: https/wss only) and reduces them to exact origins. A missing, empty or invalid value of
 * ANOTHER environment becomes null ("Not set"); the build's own environment must be valid.
 */
export function buildEnvironmentList(
  raw: Partial<Record<HostBridgeEnv, RawEnvironmentValues>>,
  own: HostBridgeEnv,
): BakedEnvironment[] {
  return ENVIRONMENT_IDS.map((id) => {
    const secure = id === 'prod';
    const values = raw[id] ?? {};
    const apiValue = values.api || (id === 'dev' ? LOCAL_API_URL : '');
    const livekitValue = values.livekit || (id === 'dev' ? LOCAL_LIVEKIT_URL : '');
    const origin = (name: string, value: string, protocols: string[]): string | null => {
      if (!value) return null;
      try {
        const url = parse(name, value, protocols);
        return url.protocol + '//' + url.host;
      } catch (error) {
        if (id === own) throw error;
        return null;
      }
    };
    return {
      id,
      apiUrl: origin('MAIN_VITE_API_URL', apiValue, secure ? ['https:'] : ['http:', 'https:']),
      livekitUrl: origin(
        'MAIN_VITE_LIVEKIT_URL',
        livekitValue,
        secure ? ['wss:'] : ['ws:', 'wss:'],
      ),
    };
  });
}

/**
 * The choice that applies: the saved id if that entry has the address, otherwise the build's own
 * environment (the default). An unknown, unset or "Not set" id falls back.
 */
export function effectiveSelection(
  list: readonly BakedEnvironment[],
  own: HostBridgeEnv,
  saved: Partial<EnvironmentSelection>,
): EnvironmentSelection {
  const pick = (id: HostBridgeEnv | undefined, field: 'apiUrl' | 'livekitUrl'): HostBridgeEnv =>
    id !== undefined && list.some((e) => e.id === id && e[field] !== null) ? id : own;
  return { apiId: pick(saved.apiId, 'apiUrl'), livekitId: pick(saved.livekitId, 'livekitUrl') };
}

/** True if both chosen entries have their address set. */
export function isSelectable(
  list: readonly BakedEnvironment[],
  selection: EnvironmentSelection,
): boolean {
  return (
    list.some((e) => e.id === selection.apiId && e.apiUrl !== null) &&
    list.some((e) => e.id === selection.livekitId && e.livekitUrl !== null)
  );
}
