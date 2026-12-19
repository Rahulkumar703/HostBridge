import { app, net, safeStorage, type BrowserWindow } from 'electron';
import { join } from 'node:path';
import {
  ANSWER_IPC,
  ANSWER_PROVIDER_IDS,
  answerContextSchema,
  answerContextUpdateSchema,
  answerKeyAddSchema,
  answerKeyEnableSchema,
  answerKeyMoveSchema,
  answerKeyRefSchema,
  answerKeyRenameSchema,
  answerProviderQuerySchema,
  answerSetSettingsSchema,
  answerSettingsSchema,
  answerThisSchema,
  DEFAULT_ANSWER_SETTINGS,
  EMPTY_ANSWER_CONTEXT,
  noPayloadSchema,
  type AnswerProviderId,
} from '@hostbridge/shared';
import { handle } from '../ipc';
import type { Logger } from '../logger';
import type { SubtitleService } from '../subtitles/service';
import { createEncryptedStore } from './answers-store';
import { createAnswersController, type AnswersController } from './controller';
import { createAnswerKeyManager, type AnswerKeyManager } from './keys';

/**
 * Realtime answers over IPC (ADR-0019). Every channel goes through handle(): sender and payload are
 * checked. Keys and context never go back to the page; only counts and key views do.
 */
export function registerAnswersIpc(
  win: BrowserWindow,
  log: Logger,
  subtitles: SubtitleService,
): AnswersController {
  const dir = app.getPath('userData');
  const keys = Object.fromEntries(
    ANSWER_PROVIDER_IDS.map((p) => [
      p,
      createAnswerKeyManager(join(dir, `answer-keys-${p}.bin`), safeStorage),
    ]),
  ) as Record<AnswerProviderId, AnswerKeyManager>;

  const controller = createAnswersController({
    fetch: (url, init) => net.fetch(url, init),
    keys,
    settingsStore: createEncryptedStore(
      join(dir, 'answer-settings.bin'),
      safeStorage,
      answerSettingsSchema,
      DEFAULT_ANSWER_SETTINGS,
    ),
    contextStore: createEncryptedStore(
      join(dir, 'answer-context.bin'),
      safeStorage,
      answerContextSchema,
      EMPTY_ANSWER_CONTEXT,
    ),
    subtitles,
    send: (event) => {
      if (!win.isDestroyed()) win.webContents.send(ANSWER_IPC.event, event);
    },
    log: (message, fields) => log.info('answers', message, fields),
  });

  handle(win, ANSWER_IPC.getSettings, noPayloadSchema, () => controller.getSettings());
  handle(win, ANSWER_IPC.setSettings, answerSetSettingsSchema, ({ settings, confirmed }) =>
    controller.setSettings(settings, confirmed),
  );
  handle(win, ANSWER_IPC.getContext, noPayloadSchema, () => controller.getContext());
  handle(win, ANSWER_IPC.getContextLengths, noPayloadSchema, () => controller.getContextLengths());
  handle(win, ANSWER_IPC.setContext, answerContextUpdateSchema, (context) =>
    controller.setContext(context),
  );
  handle(win, ANSWER_IPC.getKeys, answerProviderQuerySchema, ({ provider }) =>
    controller.getKeys(provider),
  );
  handle(win, ANSWER_IPC.addKey, answerKeyAddSchema, (input) => controller.addKey(input));
  handle(win, ANSWER_IPC.removeKey, answerKeyRefSchema, (input) => controller.removeKey(input));
  handle(win, ANSWER_IPC.enableKey, answerKeyEnableSchema, (input) => controller.enableKey(input));
  handle(win, ANSWER_IPC.renameKey, answerKeyRenameSchema, (input) => controller.renameKey(input));
  handle(win, ANSWER_IPC.moveKey, answerKeyMoveSchema, (input) => controller.moveKey(input));
  handle(win, ANSWER_IPC.recheckKeys, answerProviderQuerySchema, ({ provider }) =>
    controller.recheckKeys(provider),
  );
  handle(win, ANSWER_IPC.answerThis, answerThisSchema, ({ lineId }) =>
    controller.answerThis(lineId),
  );
  handle(win, ANSWER_IPC.cancel, noPayloadSchema, () => controller.cancel());

  app.on('will-quit', () => controller.dispose());
  void controller.init().catch(() => log.warn('answers', 'could not restore answer settings'));
  return controller;
}
