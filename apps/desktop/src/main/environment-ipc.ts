import { app, type BrowserWindow } from 'electron';
import {
  IPC,
  environmentSelectionSchema,
  noPayloadSchema,
  type EnvironmentSelection,
  type EnvironmentState,
  type HostBridgeEnv,
  type SetEnvironmentSelectionResult,
} from '@hostbridge/shared';
import { handle } from './ipc';
import { effectiveSelection, isSelectable, type BakedEnvironment } from './environments';
import { toChoices } from './environment-choices';
import { loadEnvironmentSelection, saveEnvironmentSelection } from './environment-store';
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

  handle(win, IPC.getEnvironmentState, noPayloadSchema, async (): Promise<EnvironmentState> => ({
    choices: toChoices(environments),
    selection: effectiveSelection(environments, buildEnv, await loadEnvironmentSelection(file)),
    active,
    buildEnv,
  }));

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
