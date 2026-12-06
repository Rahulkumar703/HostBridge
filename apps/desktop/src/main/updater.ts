import type { UpdateStatus } from '@hostbridge/shared';
import type { Logger } from './logger';

/** First check this long after the window is up, so starting the app never waits for it (NFR-08). */
export const FIRST_CHECK_DELAY_MS = 30_000;
/** Later checks while the app stays open. */
export const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

/** The few parts of electron-updater's `autoUpdater` this service uses (replaced in tests). */
export interface UpdateDriver {
  checkForUpdates(): Promise<unknown>;
  downloadUpdate(): Promise<unknown>;
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void;
  on(event: 'update-available', listener: (info: { version: string }) => void): unknown;
  on(event: 'update-not-available', listener: () => void): unknown;
  on(event: 'download-progress', listener: (progress: { percent: number }) => void): unknown;
  on(event: 'update-downloaded', listener: (info: { version: string }) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
}

export interface UpdaterDeps {
  /** Null when updates are off in this run (not an installed app, a test launch or a dev build). */
  driver: UpdateDriver | null;
  log: Logger;
  /** Called with every new status (the page is told; tests collect them). */
  onStatus(status: UpdateStatus): void;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => { unref?: () => void };
  clearTimer?: (timer: unknown) => void;
}

export interface Updater {
  status(): UpdateStatus;
  check(): Promise<UpdateStatus>;
  download(): Promise<UpdateStatus>;
  /** Closes the app and installs. Does nothing unless a version is downloaded. */
  install(): void;
  /** Starts the first delayed check and the 6 hour repeat. Safe to call once. */
  start(): void;
  stop(): void;
}

/** Short, plain text for the page. Never the raw error (it may hold paths or addresses). */
function plainMessage(error: unknown): string {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EAI_AGAIN|net::|network|offline/i.test(text)) {
    return 'Could not reach the update server. Check the internet connection.';
  }
  if (/404|Cannot find latest|No published versions|HttpError/i.test(text)) {
    return 'No update information was found for this version.';
  }
  if (/sha512|checksum|signature/i.test(text)) {
    return 'The downloaded update did not pass its safety check and was not installed.';
  }
  return 'The update did not work. Try again later.';
}

/**
 * The update state machine (FR-22, ADR-0017). Steps are always started by the user except the
 * check itself: found -> the user chooses Download -> downloaded -> the user chooses Restart (or the
 * update installs when the app is next closed). Every failure becomes an `error` status; nothing
 * here ever throws into the app, so a broken updater cannot stop it from starting (NFR-08).
 */
export function createUpdater(deps: UpdaterDeps): Updater {
  const { driver, log, onStatus } = deps;
  const now = deps.now ?? Date.now;
  const setTimer =
    deps.setTimer ??
    ((fn, ms): { unref?: () => void } => setTimeout(fn, ms) as { unref?: () => void });
  const clearTimer = deps.clearTimer ?? ((t: unknown): void => clearTimeout(t as never));

  let current: UpdateStatus = driver ? { state: 'idle' } : { state: 'disabled' };
  let foundVersion = '';
  let downloadedVersion = '';
  let timer: unknown;
  let interval: unknown;

  const set = (next: UpdateStatus): void => {
    current = next;
    try {
      onStatus(next);
    } catch {
      // the window may be gone
    }
  };

  const fail = (where: string, error: unknown): void => {
    log.warn('updates', `${where} failed`, {
      name: error instanceof Error ? error.name : 'unknown',
      message: (error instanceof Error ? error.message : String(error)).slice(0, 200),
    });
    set({ state: 'error', message: plainMessage(error) });
  };

  if (driver) {
    driver.on('update-available', (info) => {
      foundVersion = info.version;
      log.info('updates', 'update available', { version: info.version });
      set({ state: 'available', version: info.version });
    });
    driver.on('update-not-available', () => {
      log.info('updates', 'up to date');
      set({ state: 'up_to_date', checkedAt: now() });
    });
    driver.on('download-progress', (progress) => {
      if (current.state !== 'downloading') return;
      set({
        state: 'downloading',
        version: foundVersion,
        percent: Math.max(0, Math.min(100, Math.round(progress.percent))),
      });
    });
    driver.on('update-downloaded', (info) => {
      downloadedVersion = info.version;
      log.info('updates', 'update downloaded', { version: info.version });
      set({ state: 'downloaded', version: info.version });
    });
    driver.on('error', (error) => {
      // A check that fails on its own (no network) is not worth a log error.
      fail('update', error);
    });
  }

  // Read through a function: events change `current` while a call waits, which narrowing cannot see.
  const stateNow = (): UpdateStatus['state'] => current.state;
  const busy = (): boolean => current.state === 'checking' || current.state === 'downloading';

  const check = async (): Promise<UpdateStatus> => {
    if (!driver || busy() || current.state === 'downloaded') return current;
    set({ state: 'checking' });
    try {
      await driver.checkForUpdates();
      // The driver's events set the result. If it said nothing, do not stay on "checking".
      if (stateNow() === 'checking') set({ state: 'up_to_date', checkedAt: now() });
    } catch (error) {
      if (stateNow() === 'checking') fail('check', error);
    }
    return current;
  };

  const download = async (): Promise<UpdateStatus> => {
    if (!driver || current.state !== 'available') return current;
    set({ state: 'downloading', version: foundVersion, percent: 0 });
    try {
      await driver.downloadUpdate();
      if (stateNow() === 'downloading') {
        downloadedVersion = foundVersion;
        set({ state: 'downloaded', version: foundVersion });
      }
    } catch (error) {
      if (stateNow() === 'downloading') fail('download', error);
    }
    return current;
  };

  return {
    status: () => current,
    check,
    download,
    install(): void {
      if (!driver || current.state !== 'downloaded') return;
      log.info('updates', 'installing', { version: downloadedVersion });
      log.flushSync();
      try {
        driver.quitAndInstall(false, true); // normal installer window, start the app again after
      } catch (error) {
        fail('install', error);
      }
    },
    start(): void {
      if (!driver || timer !== undefined) return;
      const run = (): void => void check();
      const first = setTimer(run, FIRST_CHECK_DELAY_MS);
      first.unref?.();
      timer = first;
      const repeat = setTimer(function again() {
        run();
        interval = setTimer(again, CHECK_INTERVAL_MS);
        (interval as { unref?: () => void }).unref?.();
      }, CHECK_INTERVAL_MS);
      repeat.unref?.();
      interval = repeat;
    },
    stop(): void {
      if (timer !== undefined) clearTimer(timer);
      if (interval !== undefined) clearTimer(interval);
      timer = undefined;
      interval = undefined;
    },
  };
}
