import { app, type BrowserWindow } from 'electron';
import {
  IPC,
  checkServerAddressPayloadSchema,
  environmentSelectionSchema,
  noPayloadSchema,
  setServerAddressPayloadSchema,
  type CheckServerAddressResult,
  type EnvironmentSelection,
  type EnvironmentState,
  type HostBridgeEnv,
  type SetEnvironmentSelectionResult,
} from '@hostbridge/shared';
import { handle } from './ipc';
import { effectiveSelection, isSelectable, type BakedEnvironment } from './environments';
import { toChoices } from './environment-choices';
import {
  loadCustomAddress,
  loadEnvironmentSelection,
  saveCustomAddress,
  saveEnvironmentSelection,
} from './environment-store';
import { checkServerHealth } from './server-health';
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
 * Environment choice (ADR-0020). Every channel goes through handle(): sender and payload are checked.
 * The page only sends ids; main checks the entry has its address and saves it. It applies at next start.
 */
export function registerEnvironmentIpc(win: BrowserWindow, options: EnvironmentIpcOptions): void {
  const { environments, buildEnv, active, file, log } = options;

  // A prod build only uses its https/wss addresses, so it does not take a typed one.
  const customAllowed = buildEnv !== 'prod';

  handle(win, IPC.getEnvironmentState, noPayloadSchema, async (): Promise<EnvironmentState> => ({
    choices: toChoices(environments),
    customAddress: customAllowed ? await loadCustomAddress(file) : null,
    customAllowed,
    selection: effectiveSelection(environments, buildEnv, await loadEnvironmentSelection(file)),
    active,
    buildEnv,
  }));

  handle(
    win,
    IPC.checkServerAddress,
    checkServerAddressPayloadSchema,
    async ({ address }): Promise<CheckServerAddressResult> => ({
      reachable: customAllowed && (await checkServerHealth(address)),
    }),
  );

  // The address is checked again here, so a page cannot save one that never answered.
  handle(
    win,
    IPC.setServerAddress,
    setServerAddressPayloadSchema,
    async ({ address }): Promise<SetEnvironmentSelectionResult> => {
      if (!customAllowed) throw new Error('This build does not take a typed address');
      if (address !== null && !(await checkServerHealth(address))) {
        throw new Error('That address did not answer');
      }
      await saveCustomAddress(file, address);
      log.info('app', 'server address saved', { custom: address !== null });
      return { restartRequired: true };
    },
  );

  handle(
    win,
    IPC.setEnvironmentSelection,
    environmentSelectionSchema,
    async (selection): Promise<SetEnvironmentSelectionResult> => {
      if (!isSelectable(environments, selection)) throw new Error('That address is not set');
      await saveEnvironmentSelection(file, selection);
      log.info('app', 'environment choice saved', {
        apiId: selection.apiId,
        livekitId: selection.livekitId,
      });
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
