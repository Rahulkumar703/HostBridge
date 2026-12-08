import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { app, clipboard, dialog, type BrowserWindow } from 'electron';
import {
  HISTORY_IPC,
  historyAppendSchema,
  historyPruneSchema,
  historyRoomSchema,
  historySessionsResultSchema,
  noPayloadSchema,
  subtitlePrefsSchema,
  type HistoryEntry,
  type SubtitlePrefs,
} from '@hostbridge/shared';
import { handle } from '../ipc';
import type { Logger } from '../logger';
import type { SafeStorageLike } from '../secure-store';
import { loadSubtitlePrefs, saveSubtitlePrefs } from '../window-settings-store';
import { fileStamp, formatHistory } from './format';
import { createHistoryStore, type HistoryStore } from './store';

/** Called by the sign-in code of main, so the page never names the account. */
export interface HistoryAccount {
  setAccount(id: string | null): void;
  /** Sign-out: deletes the signed-in account's history. */
  signedOut(): Promise<void>;
}

export interface HistoryService extends HistoryAccount {
  store: HistoryStore;
  account(): string | null;
}

export function createHistoryService(
  dir: string,
  safe: SafeStorageLike,
  log: Logger,
): HistoryService {
  const store = createHistoryStore({
    dir,
    safe,
    log: (message, fields) => log.info('history', message, fields),
  });
  let account: string | null = null;
  return {
    store,
    account: () => account,
    setAccount(id) {
      account = id;
    },
    async signedOut() {
      const id = account;
      account = null;
      if (id) await store.removeAccount(id).catch(() => 0);
    },
  };
}

export const historyDir = (): string => join(app.getPath('userData'), 'history');

/**
 * History and subtitle preferences over IPC. Every channel goes through handle() (sender and size
 * checked). The page never sends the account; texts never go to the log.
 */
export function registerHistoryIpc(
  win: BrowserWindow,
  log: Logger,
  service: HistoryService,
  settingsFile: string,
): void {
  const { store } = service;
  void store.pruneAge().catch(() => log.warn('history', 'age prune failed'));

  const needAccount = (): string => {
    const id = service.account();
    if (!id) throw new Error('Not signed in');
    return id;
  };

  handle(win, HISTORY_IPC.append, historyAppendSchema, async ({ code, session, entries }) => {
    const id = service.account();
    if (!id) return; // not signed in: nothing is saved
    const prefs = await loadSubtitlePrefs(settingsFile);
    if (!prefs.saveHistory || !prefs.historyNoticeAccepted) return;
    await store.append(id, code, session, entries);
  });
  handle(win, HISTORY_IPC.get, historyRoomSchema, ({ code, session }) =>
    store.read(needAccount(), code, session),
  );
  handle(win, HISTORY_IPC.sessions, historyRoomSchema, async ({ code }) =>
    historySessionsResultSchema.parse(await store.sessions(needAccount(), code)),
  );
  handle(win, HISTORY_IPC.summary, historyRoomSchema, ({ code }) =>
    store.summary(needAccount(), code),
  );
  handle(win, HISTORY_IPC.copy, historyRoomSchema, async ({ code, session }) => {
    const entries = await store.read(needAccount(), code, session);
    if (entries.length > 0) {
      clipboard.writeText(formatHistory(code, entries, session ? entries[0]?.t : undefined));
    }
    return { count: entries.length };
  });
  handle(win, HISTORY_IPC.export, historyRoomSchema, async ({ code, session }) => {
    const entries: HistoryEntry[] = await store.read(needAccount(), code, session);
    const first = entries[0];
    if (!first) return { saved: false, count: 0 };
    const startedAt = session ? first.t : undefined;
    const name =
      startedAt === undefined
        ? `hostbridge-room-${code}.txt`
        : `hostbridge-room-${code}-${fileStamp(startedAt)}.txt`;
    const result = await dialog.showSaveDialog(win, {
      title: 'Export room history',
      defaultPath: join(app.getPath('documents'), name),
      filters: [{ name: 'Text', extensions: ['txt'] }],
    });
    if (result.canceled || !result.filePath) return { saved: false, count: entries.length };
    await writeFile(result.filePath, formatHistory(code, entries, startedAt), 'utf8');
    log.info('history', 'exported', { entries: entries.length });
    return { saved: true, count: entries.length };
  });
  handle(win, HISTORY_IPC.delete, historyRoomSchema, ({ code, session }) =>
    session ? store.removeSession(needAccount(), code, session) : store.remove(needAccount(), code),
  );
  handle(win, HISTORY_IPC.prune, historyPruneSchema, async ({ liveCodes }) => {
    await store.prune(needAccount(), liveCodes);
  });
  handle(win, HISTORY_IPC.deleteAll, noPayloadSchema, () => store.removeAll());

  handle(win, HISTORY_IPC.getSubtitlePrefs, noPayloadSchema, () => loadSubtitlePrefs(settingsFile));
  handle(win, HISTORY_IPC.setSubtitlePrefs, subtitlePrefsSchema, async (prefs: SubtitlePrefs) => {
    if (prefs.saveHistory && !prefs.historyNoticeAccepted) {
      throw new Error('Confirm the privacy notice first');
    }
    await saveSubtitlePrefs(settingsFile, prefs);
    return prefs;
  });
}
