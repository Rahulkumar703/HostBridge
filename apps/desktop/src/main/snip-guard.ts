import { execFile } from 'node:child_process';

/**
 * Image names of the Windows screen-snipping tools (heuristic, from Windows knowledge, not an official
 * list): SnippingTool.exe (Windows 11 app and Windows 10 classic tool), ScreenClippingHost.exe (the
 * Win+Shift+S overlay host), ScreenSketch.exe (Windows 10 Snip & Sketch).
 */
export const SNIPPING_PROCESSES = [
  'snippingtool.exe',
  'screenclippinghost.exe',
  'screensketch.exe',
] as const;

/** The Win+Shift+S overlay host: it runs only while a capture is in progress. */
const OVERLAY_PROCESSES = ['screenclippinghost.exe'] as const;
/**
 * The Snipping Tool apps can idle in the background after they are closed (Windows 11 keeps them), so
 * their mere presence is not enough: they count only with a visible, running window.
 */
const APP_PROCESSES = ['snippingtool.exe', 'screensketch.exe'] as const;

/** The overlay can appear a little after our window lost focus. */
export const SNIP_CHECK_DELAY_MS = 400;
/** One-shot safety net: go back on top even if focus never returns. */
export const SNIP_SUSPEND_TIMEOUT_MS = 120_000;
const TASKLIST_TIMEOUT_MS = 3000;

/** True when a `tasklist /FO CSV /NH` listing contains a snipping tool. Never throws. */
export function hasSnippingProcess(output: unknown): boolean {
  if (typeof output !== 'string') return false;
  for (const line of output.split(/\r?\n/)) {
    const match = /^"([^"]+)"/.exec(line.trim());
    const name = match?.[1]?.toLowerCase();
    if (name && (SNIPPING_PROCESSES as readonly string[]).includes(name)) return true;
  }
  return false;
}

function processName(line: string): string | undefined {
  return /^"([^"]+)"/.exec(line.trim())?.[1]?.toLowerCase();
}

/** 'overlay' = a capture overlay host runs; 'app' = a snipping app process runs; else null. Never throws. */
export function snippingKind(output: unknown): 'overlay' | 'app' | null {
  if (typeof output !== 'string') return null;
  let kind: 'overlay' | 'app' | null = null;
  for (const line of output.split(/\r?\n/)) {
    const name = processName(line);
    if (!name) continue;
    if ((OVERLAY_PROCESSES as readonly string[]).includes(name)) return 'overlay';
    if ((APP_PROCESSES as readonly string[]).includes(name)) kind = 'app';
  }
  return kind;
}

/**
 * True when a `tasklist /V /FO CSV /NH` listing shows a snipping app with a real window that is not
 * suspended (columns: name, pid, session, session#, memory, status, user, cpu time, window title).
 */
export function hasVisibleSnippingWindow(output: unknown): boolean {
  if (typeof output !== 'string') return false;
  for (const line of output.split(/\r?\n/)) {
    const name = processName(line);
    if (!name || !(APP_PROCESSES as readonly string[]).includes(name)) continue;
    const fields = [...line.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? '');
    const status = (fields[5] ?? '').toLowerCase();
    const title = (fields[8] ?? '').trim();
    if (title !== '' && title.toUpperCase() !== 'N/A' && status !== 'suspended') return true;
  }
  return false;
}

/** Like listProcesses, with status and window titles (slower: only used when an app process exists). */
export function listProcessesVerbose(): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile(
        'tasklist',
        ['/V', '/FO', 'CSV', '/NH'],
        { timeout: 8000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
        (error, stdout) => resolve(error ? '' : String(stdout)),
      );
    } catch {
      resolve('');
    }
  });
}

/** Lists running processes as `tasklist` CSV text; resolves to '' on any failure. */
export function listProcesses(): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile(
        'tasklist',
        ['/FO', 'CSV', '/NH'],
        { timeout: TASKLIST_TIMEOUT_MS, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
        (error, stdout) => resolve(error ? '' : String(stdout)),
      );
    } catch {
      resolve('');
    }
  });
}

interface GuardedWindow {
  isDestroyed(): boolean;
  isFocused(): boolean;
  setAlwaysOnTop(flag: boolean): void;
}

interface GuardedTop {
  get(): boolean;
  reassert(): void;
}

export interface SnipGuard {
  /** Call on the window 'blur' event. */
  onBlur(): void;
  /** Call on the window 'focus' event, before reasserting. */
  onFocus(): void;
  /** The reassert to use everywhere: does nothing while suspended for a snipping tool. */
  reassert(): void;
  suspended(): boolean;
  /**
   * The user's screenshot key: lowers the window for up to SCREENSHOT_PAUSE_MS (or until it gets focus),
   * or restores it when already lowered. Returns true when now lowered. No-op (false) when always-on-top
   * is off. Never touches focus or visibility.
   */
  togglePause(): boolean;
  dispose(): void;
}

/** How long the screenshot key keeps the window lowered at most. */
export const SCREENSHOT_PAUSE_MS = 30_000;

/**
 * While a Windows snipping tool is running after the window lost focus, stops keeping the window above
 * it (so the overlay can be dragged over the window) and lowers the window. Goes back on top when the
 * window gets focus again or after a single safety timeout. Event driven: at most two checks per blur,
 * no repeating timers. Does nothing outside Windows or when always-on-top is off.
 */
export function createSnipGuard(
  win: GuardedWindow,
  top: GuardedTop,
  deps: {
    list?: () => Promise<string>;
    listVerbose?: () => Promise<string>;
    platform?: string;
    /** Short event names only: never user data or process lists. */
    log?: (event: string) => void;
  } = {},
): SnipGuard {
  const log = (event: string): void => {
    try {
      deps.log?.(event);
    } catch {
      // logging must never break the guard
    }
  };
  const list = deps.list ?? listProcesses;
  const listVerbose = deps.listVerbose ?? listProcessesVerbose;
  const platform = deps.platform ?? process.platform;
  let isSuspended = false;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let safetyTimer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0; // invalidates checks that are still running
  let active = false; // a check chain is waiting or running (debounce)

  const clearCheck = () => {
    if (checkTimer) clearTimeout(checkTimer);
    checkTimer = undefined;
    active = false;
    generation += 1;
  };
  const resume = () => {
    if (safetyTimer) clearTimeout(safetyTimer);
    safetyTimer = undefined;
    if (!isSuspended) return;
    isSuspended = false;
    top.reassert();
  };
  const suspend = (timeoutMs = SNIP_SUSPEND_TIMEOUT_MS) => {
    isSuspended = true;
    win.setAlwaysOnTop(false);
    if (safetyTimer) clearTimeout(safetyTimer);
    safetyTimer = setTimeout(() => {
      log('snip-guard: lowered window restored by timeout');
      resume();
    }, timeoutMs);
  };
  const schedule = (attempt: number) => {
    const mine = generation;
    checkTimer = setTimeout(() => {
      checkTimer = undefined;
      void (async () => {
        let found = false;
        let lastKind: 'overlay' | 'app' | null = null;
        try {
          const kind = snippingKind(await list());
          lastKind = kind;
          found =
            kind === 'overlay' || (kind === 'app' && hasVisibleSnippingWindow(await listVerbose()));
        } catch {
          found = false;
        }
        if (mine !== generation) return;
        if (win.isDestroyed() || win.isFocused()) {
          active = false;
          log('snip-guard: check skipped, window focused again');
        } else if (found) {
          active = false;
          log(
            lastKind === 'overlay'
              ? 'snip-guard: blur check found overlay'
              : 'snip-guard: blur check found app',
          );
          suspend();
        } else if (attempt < 2) schedule(attempt + 1);
        else {
          active = false;
          log('snip-guard: blur check found none');
        }
      })();
    }, SNIP_CHECK_DELAY_MS);
  };

  return {
    onBlur() {
      if (platform !== 'win32' || isSuspended || active || !top.get()) return;
      active = true;
      schedule(1);
    },
    onFocus() {
      clearCheck();
      resume();
    },
    reassert() {
      if (!isSuspended) top.reassert();
    },
    suspended: () => isSuspended,
    togglePause() {
      if (win.isDestroyed()) return false;
      if (isSuspended) {
        log('snip-guard: screenshot pause ended by key');
        resume();
        return false;
      }
      if (!top.get()) return false;
      clearCheck();
      log('snip-guard: screenshot pause started');
      suspend(SCREENSHOT_PAUSE_MS);
      return true;
    },
    dispose() {
      clearCheck();
      if (safetyTimer) clearTimeout(safetyTimer);
      safetyTimer = undefined;
      isSuspended = false;
    },
  };
}
