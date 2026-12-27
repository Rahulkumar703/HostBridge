import type { BrowserWindow } from 'electron';
import {
  CAPTIONS_MOVE_HASH,
  FLOAT_BROWSER_IPC,
  type CaptionRow,
  type FloatIndicators,
  type FloatLive,
  type FloatPlaces,
  type FloatPrefs,
  type FloatPrefsUpdate,
} from '@hostbridge/shared';
import type { CaptureVisibility } from '../capture-visibility';
import { keepInside, type Rect } from '../window-placement';

/** Shown for a moment when the subtitles window is switched on, so it can be put in place. */
export const HINT_ROW: CaptionRow = {
  name: '',
  tone: 0,
  text: 'Captions show here. Drag to move.',
};
export const HINT_MS = 6000;
/** A subtitles window with nothing to show for this long is closed; the next words open it again. */
export const CAPTIONS_IDLE_MS = 60_000;
export const CAPTIONS_WIDTH = 720;
const CAPTIONS_FIRST_HEIGHT = 48;
const CAPTIONS_MARGIN = 24;
const BROWSER_SIZE = { width: 520, height: 640 };
const BROWSER_MARGIN = 24;

export interface FloatsDeps {
  win: BrowserWindow;
  createBrowserWindow(bounds: Rect): BrowserWindow;
  createCaptionsWindow(bounds: Rect): BrowserWindow;
  /** The work area of the screen nearest to a rectangle. */
  workAreaFor(bounds: Rect): Rect;
  /** The person wants the main window on top (it can be lowered for a moment, for a snip). */
  mainWantsTop(): boolean;
  /** Hidden from screen share or not: one choice for every window. */
  captureVisibility: Pick<CaptureVisibility, 'get' | 'subscribe'>;
  /** The key that ends click-through. */
  clickThroughKey(): string;
  prefs: FloatPrefs;
  savePrefs(prefs: FloatPrefs): void;
  places: FloatPlaces;
  savePlaces(places: FloatPlaces): void;
  onPrefs(prefs: FloatPrefs): void;
  /** Never receives subtitle text. */
  log(event: string, data?: Record<string, string | number>): void;
}

export interface Floats {
  getPrefs(): FloatPrefs;
  setPrefs(update: FloatPrefsUpdate): FloatPrefs;
  setCaptions(rows: CaptionRow[]): void;
  /** What is live in the call, for the browser's own window. */
  setLive(live: FloatLive): void;
  getIndicators(): FloatIndicators;
  /** The browser's own window. `onClose`: the person closed it another way (Alt+F4). */
  openBrowser(onClose: () => void): BrowserWindow;
  closeBrowser(): void;
  /** Out of screen captures whatever the setting is, for one screenshot; false: as set. */
  hideFromCapture(hidden: boolean): void;
  setClickThrough(on: boolean): void;
  /** Both windows are equally see-through. */
  setOpacity(opacity: number): void;
  /** The browser's own window while it can be seen: the window keys act on it too. */
  shownBrowser(): BrowserWindow | null;
  /** A window key moved it. */
  rememberPlace(): void;
  /** One of these windows is on screen. */
  anyShown(): boolean;
  /** Brings them back inside a screen (a monitor was unplugged). */
  reclamp(): void;
}

/** The detached windows (ADR-0039): on top of other apps, and otherwise like the main window. */
export function createFloats(deps: FloatsDeps): Floats {
  const { win } = deps;
  let prefs = { ...deps.prefs };
  let places = { ...deps.places };
  let browser: BrowserWindow | null = null;
  let captions: BrowserWindow | null = null;
  let hiddenForPicture = false;
  let clickThrough = false;
  const nothingLive: FloatLive = { mic: false, camera: false, sharing: false };
  let live = nothingLive;

  let rows: CaptionRow[] = [];
  let hint = false;
  let hintTimer: ReturnType<typeof setTimeout> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let loaded = false;
  /** One page call at a time; what arrives meanwhile replaces what waits. */
  let drawing = false;
  let drawn = '[]';
  /** The height the words need. Not read back from the window: screen scaling rounds it. */
  let needed = CAPTIONS_FIRST_HEIGHT;
  let settling: Rect | null = null;

  /** Not hidden by its key. A minimized window counts: these stay on screen then. */
  const mainUp = (): boolean => win.isVisible() || win.isMinimized();
  const each = (run: (float: BrowserWindow) => void): void => {
    for (const float of [browser, captions]) if (float && !float.isDestroyed()) run(float);
  };
  const protect = (float: BrowserWindow): void =>
    float.setContentProtection(hiddenForPicture || deps.captureVisibility.get());
  const getIndicators = (): FloatIndicators => ({
    ...live,
    hidden: deps.captureVisibility.get(),
    plainPanels: prefs.plainPanels,
    clickThroughKey: clickThrough ? deps.clickThroughKey() : null,
  });
  const tellBrowser = (): void => {
    if (browser && !browser.isDestroyed())
      browser.webContents.send(FLOAT_BROWSER_IPC.indicators, getIndicators());
  };
  /**
   * As the main window; lowered for a moment (a snip), all make way. But captions are there to lie over
   * other apps, so they stay on top when the person switched that off for the main window.
   */
  const setTop = (float: BrowserWindow, mainOnTop: boolean): void => {
    if (mainOnTop || (float === captions && !deps.mainWantsTop()))
      float.setAlwaysOnTop(true, 'screen-saver');
    else float.setAlwaysOnTop(false);
  };
  const prepare = (float: BrowserWindow): void => {
    protect(float); // before it is shown for the first time
    float.on('show', () => protect(float));
    float.setIgnoreMouseEvents(clickThrough);
    setTop(float, win.isAlwaysOnTop());
    float.removeMenu();
  };
  const savePlaces = (): void => deps.savePlaces({ ...places });

  const wanted = (): CaptionRow[] => (rows.length > 0 ? rows : hint ? [HINT_ROW] : []);
  const placeCaptions = (height: number): Rect => {
    const area = deps.workAreaFor(win.getBounds());
    const width = Math.min(CAPTIONS_WIDTH, area.width);
    const at = places.captions ?? {
      x: Math.round(area.x + (area.width - width) / 2),
      bottom: area.y + area.height - CAPTIONS_MARGIN,
    };
    const bounds = { x: at.x, y: at.bottom - height, width, height };
    return keepInside(bounds, deps.workAreaFor(bounds));
  };
  const place = (target: BrowserWindow): void => {
    settling = placeCaptions(needed);
    target.setBounds(settling);
  };
  /** Seen on Windows: with a new height, the new position can get lost. Set it once more then. */
  const settle = (target: BrowserWindow): void => {
    const wantedAt = settling;
    settling = null;
    if (wantedAt && Math.abs(target.getBounds().y - wantedAt.y) > 1) target.setBounds(wantedAt);
  };
  const closeCaptions = (): void => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const old = captions;
    captions = null;
    if (old && !old.isDestroyed()) old.destroy();
  };
  const showCaptions = (): void => {
    if (!captions || !loaded) return;
    const visible = drawn !== '[]' && wanted().length > 0 && mainUp();
    if (!visible) captions.hide();
    else if (!captions.isVisible()) {
      captions.showInactive();
      place(captions);
    }
  };
  const draw = (): void => {
    const target = captions;
    if (!target || !loaded || drawing) return;
    // JSON only: subtitle text is data, never part of the script's own source.
    const data = JSON.stringify(wanted());
    if (data === drawn) return showCaptions();
    drawing = true;
    void target.webContents
      .executeJavaScript(`window.hbCaptions?.({ rows: ${data}, compact: false })`)
      .catch(() => 0)
      .then((height: unknown) => {
        if (captions !== target || target.isDestroyed()) return;
        drawing = false;
        drawn = data;
        if (typeof height === 'number' && height >= 1 && height < 1000) {
          if (Math.ceil(height) !== needed || !target.isVisible()) {
            needed = Math.ceil(height);
            place(target);
          }
        }
        draw();
      });
  };
  const openCaptions = (): void => {
    const created = deps.createCaptionsWindow(placeCaptions(CAPTIONS_FIRST_HEIGHT));
    captions = created;
    loaded = false;
    drawing = false;
    drawn = '[]';
    needed = CAPTIONS_FIRST_HEIGHT;
    prepare(created);
    created.on('resize', () => {
      if (captions === created) settle(created);
    });
    created.on('moved', () => {
      if (captions !== created) return;
      const { x, y, height } = created.getBounds();
      places = { ...places, captions: { x, bottom: y + height } };
      savePlaces();
    });
    created.on('closed', () => {
      if (captions === created) captions = null;
    });
    created.webContents.on('did-finish-load', () => {
      if (captions !== created) return;
      loaded = true;
      draw();
    });
    // Its button: back into the main window.
    created.webContents.on('did-navigate-in-page', (_event, url) => {
      if (captions === created && new URL(url).hash.startsWith(CAPTIONS_MOVE_HASH))
        setPrefs({ captions: false });
    });
    created.webContents.on('render-process-gone', (_event, details) => {
      if (captions !== created) return;
      deps.log('captions-gone', { reason: details.reason });
      closeCaptions(); // made again for the next words
    });
  };
  const syncCaptions = (): void => {
    if (!prefs.captions) return closeCaptions();
    if (wanted().length > 0) {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = null;
      if (!captions) openCaptions();
    } else if (captions) idleTimer ??= setTimeout(closeCaptions, CAPTIONS_IDLE_MS);
    draw();
  };
  const showHint = (on: boolean): void => {
    if (hintTimer) clearTimeout(hintTimer);
    hintTimer = on
      ? setTimeout(() => {
          showHint(false);
          syncCaptions();
        }, HINT_MS)
      : null;
    hint = on;
  };

  function setPrefs(update: FloatPrefsUpdate): FloatPrefs {
    const before = prefs;
    prefs = { ...prefs, ...update };
    deps.savePrefs({ ...prefs });
    tellBrowser();
    if (prefs.captions !== before.captions) showHint(prefs.captions);
    syncCaptions();
    deps.onPrefs({ ...prefs });
    return { ...prefs };
  }

  const closeBrowser = (): void => {
    const old = browser;
    browser = null;
    if (old && !old.isDestroyed()) old.destroy();
  };

  deps.captureVisibility.subscribe(() => {
    each(protect);
    tellBrowser();
  });
  // One key hides everything: they go and come back with the main window. Minimizing it does not
  // hide them, so they can be used on their own.
  win.on('hide', () => each((float) => float.hide()));
  win.on('show', () => {
    if (browser && !browser.isDestroyed()) browser.showInactive();
    showCaptions();
  });
  win.on('always-on-top-changed', (_event, on) => each((float) => setTop(float, on)));
  // The page is gone, and with it whoever says when subtitles end.
  const pageGone = (): void => {
    rows = [];
    live = nothingLive;
    tellBrowser();
    syncCaptions();
  };
  win.webContents.on('did-start-loading', pageGone);
  win.webContents.on('render-process-gone', pageGone);
  win.on('closed', () => {
    showHint(false);
    closeCaptions();
    closeBrowser();
  });

  return {
    getPrefs: () => ({ ...prefs }),
    setPrefs,
    getIndicators,
    setLive(next) {
      live = next;
      tellBrowser();
    },
    setCaptions(next) {
      rows = next;
      if (rows.length > 0) showHint(false);
      syncCaptions();
    },
    openBrowser(onClose) {
      closeBrowser();
      const area = deps.workAreaFor(places.browser ?? win.getBounds());
      const first = {
        ...BROWSER_SIZE,
        x: area.x + area.width - BROWSER_SIZE.width - BROWSER_MARGIN,
        y: area.y + BROWSER_MARGIN,
      };
      const created = deps.createBrowserWindow(keepInside(places.browser ?? first, area));
      browser = created;
      prepare(created);
      created.setOpacity(win.getOpacity());
      const moved = (): void => {
        if (browser !== created || created.isFullScreen() || created.isMaximized()) return;
        places = { ...places, browser: created.getBounds() };
        savePlaces();
      };
      created.on('moved', moved);
      created.on('resized', moved);
      created.on('close', (event) => {
        if (browser !== created) return;
        event.preventDefault(); // the website is moved out first
        onClose();
      });
      created.once('ready-to-show', () => {
        if (browser === created && mainUp()) created.show();
      });
      return created;
    },
    closeBrowser,
    hideFromCapture(hidden) {
      hiddenForPicture = hidden;
      each(protect);
    },
    setClickThrough(on) {
      clickThrough = on;
      each((float) => float.setIgnoreMouseEvents(on));
      tellBrowser();
    },
    setOpacity(opacity) {
      if (browser && !browser.isDestroyed()) browser.setOpacity(opacity);
    },
    shownBrowser: () => (browser && !browser.isDestroyed() && browser.isVisible() ? browser : null),
    rememberPlace() {
      if (!browser || browser.isDestroyed() || browser.isFullScreen() || browser.isMaximized())
        return;
      places = { ...places, browser: browser.getBounds() };
      savePlaces();
    },
    anyShown: () => {
      let shown = false;
      each((float) => (shown ||= float.isVisible()));
      return shown;
    },
    reclamp() {
      each((float) => {
        if (float.isFullScreen() || float.isMaximized()) return;
        const bounds = float.getBounds();
        float.setBounds(keepInside(bounds, deps.workAreaFor(bounds)));
      });
    },
  };
}
