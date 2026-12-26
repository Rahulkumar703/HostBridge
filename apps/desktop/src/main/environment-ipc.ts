import { rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { app, type BrowserWindow } from 'electron';
import {
  BUILTIN_SERVER_ID,
  IPC,
  addServerPayloadSchema,
  checkServerAddressPayloadSchema,
  checkServerPayloadSchema,
  environmentSelectionSchema,
  noPayloadSchema,
  removeServerPayloadSchema,
  type CheckServerAddressResult,
  type EnvironmentState,
  type EnvironmentSelection,
  type HostBridgeEnv,
  type ServerListResult,
  type SetEnvironmentSelectionResult,
} from '@hostbridge/shared';
import { handle } from './ipc';
import {
  MAX_SERVERS,
  builtinServer,
  effectiveSelection,
  serverIdFor,
  sessionFileName,
} from './environments';
import type { BakedEnvironment } from './environments';
import { loadEnvironmentStore, saveEnvironmentStore, withServer } from './environment-store';
import { checkApiHealth, checkServerHealth } from './server-health';
import type { Logger } from './logger';

export interface EnvironmentIpcOptions {
  environments: readonly BakedEnvironment[];
  /** The environment this build was made for. */
  buildEnv: HostBridgeEnv;
  /** What this running app uses now. */
  active: EnvironmentSelection;
  file: string;
  log: Logger;
}

/**
 * Server choice (ADR-0021). Every channel goes through handle(): sender and payload are checked.
 * The page only sends ids and typed addresses; main validates, checks and saves them. A change of
 * the selected server applies at next start.
 */
export function registerEnvironmentIpc(win: BrowserWindow, options: EnvironmentIpcOptions): void {
  const { environments, buildEnv, active, file, log } = options;

  // A prod build only uses its https/wss addresses, so it does not take a typed one.
  const customAllowed = buildEnv !== 'prod';
  const builtin = builtinServer(environments, buildEnv);

  const listResult = (
    store: Awaited<ReturnType<typeof loadEnvironmentStore>>,
  ): ServerListResult => ({
    servers: store.servers,
    selection: effectiveSelection(store.servers, store.selectedId, customAllowed),
  });

  handle(win, IPC.getEnvironmentState, noPayloadSchema, async (): Promise<EnvironmentState> => {
    if (!builtin) throw new Error('The built-in server has no address');
    const store = await loadEnvironmentStore(file);
    const { servers, selection } = listResult(store);
    return {
      builtin,
      servers: customAllowed ? servers : [],
      customAllowed,
      selection,
      active,
    };
  });

  handle(
    win,
    IPC.checkServerAddress,
    checkServerAddressPayloadSchema,
    async ({ address }): Promise<CheckServerAddressResult> => ({
      reachable: customAllowed && (await checkServerHealth(address)),
    }),
  );

  // Tiles: the built-in server or one the user saved; any other id is not known and not reachable.
  handle(
    win,
    IPC.checkServer,
    checkServerPayloadSchema,
    async ({ serverId }): Promise<CheckServerAddressResult> => {
      if (serverId === BUILTIN_SERVER_ID) {
        return { reachable: builtin !== null && (await checkApiHealth(builtin.apiUrl)) };
      }
      const saved = (await loadEnvironmentStore(file)).servers.find((s) => s.id === serverId);
      return {
        reachable: customAllowed && saved !== undefined && (await checkServerHealth(saved.address)),
      };
    },
  );

  // Without `force` the address is checked again here, so a page cannot save a silent one by mistake.
  handle(
    win,
    IPC.addServer,
    addServerPayloadSchema,
    async ({ address, force }): Promise<ServerListResult> => {
      if (!customAllowed) throw new Error('This build does not take a typed address');
      const store = await loadEnvironmentStore(file);
      const id = serverIdFor(address);
      if (!store.servers.some((s) => s.id === id)) {
        if (store.servers.length >= MAX_SERVERS) throw new Error('The server list is full');
        if (!force && !(await checkServerHealth(address))) {
          throw new Error('That address did not answer');
        }
      }
      const next = { ...store, servers: withServer(store.servers, address) };
      await saveEnvironmentStore(file, next);
      log.info('app', 'server added', { count: next.servers.length });
      return listResult(next);
    },
  );

  handle(
    win,
    IPC.removeServer,
    removeServerPayloadSchema,
    async ({ serverId }): Promise<ServerListResult> => {
      const store = await loadEnvironmentStore(file);
      const servers = store.servers.filter((s) => s.id !== serverId);
      const next = {
        servers,
        selectedId: store.selectedId === serverId ? BUILTIN_SERVER_ID : store.selectedId,
      };
      await saveEnvironmentStore(file, next);
      // Its saved sign-in goes too.
      if (servers.length < store.servers.length) {
        await rm(join(dirname(file), sessionFileName(serverId)), { force: true });
      }
      log.info('app', 'server removed', { count: servers.length });
      return listResult(next);
    },
  );

  handle(
    win,
    IPC.setEnvironmentSelection,
    environmentSelectionSchema,
    async ({ serverId }): Promise<SetEnvironmentSelectionResult> => {
      const store = await loadEnvironmentStore(file);
      const known =
        serverId === BUILTIN_SERVER_ID ||
        (customAllowed && store.servers.some((s) => s.id === serverId));
      if (!known) throw new Error('That server is not in the list');
      await saveEnvironmentStore(file, { ...store, selectedId: serverId });
      log.info('app', 'server choice saved', { builtin: serverId === BUILTIN_SERVER_ID });
      return { restartRequired: true };
    },
  );

  // Relaunch starts the new instance after this one exits; quit (not exit) lets the log flush.
  handle(win, IPC.restartApp, noPayloadSchema, () => {
    log.info('app', 'restart requested');
    app.relaunch();
    app.quit();
  });
}
