import type { EnvironmentSelection, HostBridgeEnv } from '@hostbridge/shared';
import {
  LOCAL_API_URL,
  LOCAL_LIVEKIT_URL,
  customUrls,
  effectiveSelection,
  parse,
  type BakedEnvironment,
} from './environments';

export { LOCAL_API_URL, LOCAL_LIVEKIT_URL };

/**
 * Build-time configuration of the desktop app: which environment it is built for, and where the
 * API and the LiveKit server are. The environment comes from the build mode (`--mode dev|preprod|prod`)
 * and the addresses from MAIN_VITE_* variables in `.env.<mode>` (see apps/desktop/.env.example).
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
  /** Which environment's API and LiveKit address are in use (the build's own unless the user chose). */
  selection: EnvironmentSelection;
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

interface BuildEnv {
  /** The electron-vite mode of the build (import.meta.env.MODE). */
  MODE?: string | undefined;
  MAIN_VITE_API_URL?: string | undefined;
  MAIN_VITE_LIVEKIT_URL?: string | undefined;
}

export interface ConfigOptions {
  /** The addresses of all environments baked into the build (ADR-0020). */
  environments?: readonly BakedEnvironment[];
  /** The saved choice (by id); unknown or unset parts fall back to the build's own environment. */
  saved?: Partial<EnvironmentSelection>;
  /** An address the user typed (name or IP, optional :port); replaces the list. Ignored in prod builds. */
  customAddress?: string | null;
}

export function loadRuntimeConfig(env: BuildEnv, options: ConfigOptions = {}): RuntimeConfig {
  const environment = resolveEnvironment(env.MODE);
  const list = options.environments ?? [];
  const selection = effectiveSelection(list, environment, options.saved ?? {});
  // A chosen entry always has its address (effectiveSelection checks); otherwise this build's own value.
  const chosen = (id: HostBridgeEnv, field: 'apiUrl' | 'livekitUrl'): string | null =>
    list.find((e) => e.id === id)?.[field] ?? null;
  // An address the user typed replaces the list, but never in a prod build (https/wss only there).
  const custom =
    options.customAddress && environment !== 'prod' ? customUrls(options.customAddress) : null;
  const apiValue =
    custom?.apiUrl ||
    chosen(selection.apiId, 'apiUrl') ||
    env.MAIN_VITE_API_URL ||
    (environment === 'dev' ? LOCAL_API_URL : '');
  const livekitValue =
    custom?.livekitUrl ||
    chosen(selection.livekitId, 'livekitUrl') ||
    env.MAIN_VITE_LIVEKIT_URL ||
    (environment === 'dev' ? LOCAL_LIVEKIT_URL : '');
  if (!apiValue) throw new Error(`MAIN_VITE_API_URL is required in ${environment}`);
  if (!livekitValue) throw new Error(`MAIN_VITE_LIVEKIT_URL is required in ${environment}`);

  // Strictness follows the target: prod addresses must be https and wss.
  const api = parse(
    'MAIN_VITE_API_URL',
    apiValue,
    !custom && selection.apiId === 'prod' ? ['https:'] : ['http:', 'https:'],
  );
  const livekit = parse(
    'MAIN_VITE_LIVEKIT_URL',
    livekitValue,
    !custom && selection.livekitId === 'prod' ? ['wss:'] : ['ws:', 'wss:'],
  );

  // LiveKit's client also calls HTTP(S) endpoints on the same host (connection checks).
  const livekitHttp = `${livekit.protocol === 'wss:' ? 'https:' : 'http:'}//${livekit.host}`;

  return {
    env: environment,
    selection,
    apiUrl: api.origin,
    livekitUrl: `${livekit.protocol}//${livekit.host}`,
    connectOrigins: [...new Set([api.origin, `${livekit.protocol}//${livekit.host}`, livekitHttp])],
  };
}
