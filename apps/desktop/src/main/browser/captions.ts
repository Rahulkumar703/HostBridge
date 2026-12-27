import type { BrowserWindow, WebContentsView } from 'electron';
import { CAPTIONS_MOVE_HASH, type CaptionDrag, type CaptionView } from '@hostbridge/shared';
import { clampToContent } from './clamp';

/** At most one drag message in this time (ms). */
export const DRAG_INTERVAL_MS = 16;
/** Chromium's "load was aborted" code: not a failure. */
const ERR_ABORTED = -3;

export interface CaptionsDeps {
  win: BrowserWindow;
  /** A new sandboxed view without a preload, in the app's own session. */
  createView(): WebContentsView;
  /** The app's captions page. */
  url: string;
  /** Gives the keyboard back to the website. */
  focusSite(): void;
  sendDrag(drag: CaptionDrag): void;
  /** Their button: into a window of their own. */
  detach(): void;
  /** Never receives caption text. */
  log(event: string, data?: Record<string, string | number>): void;
}

export interface Captions {
  set(captions: CaptionView): void;
  /** The website is on screen or not: captions follow it. */
  show(siteShown: boolean): void;
  /** Call after the website view was added, so the captions stay above it. */
  raise(): void;
  destroy(): void;
}

/** The small transparent view that draws captions above the website (ADR-0033). */
export function createCaptions(deps: CaptionsDeps): Captions {
  const { win } = deps;
  let view: WebContentsView | null = null;
  let latest: CaptionView = null;
  let siteShown = false;
  let loaded = false;
  /** One page call at a time; what arrives meanwhile replaces what waits. */
  let running = false;
  let sent: string | null = null;
  /** What the page shows is from before the captions went away: not shown until it is redrawn. */
  let stale = true;
  /** The mouse's screen position while dragging; null otherwise. */
  let dragY: number | null = null;
  let dragged = 0;
  let dragTimer: ReturnType<typeof setTimeout> | null = null;

  const sendDragged = (): void => {
    if (dragTimer) clearTimeout(dragTimer);
    dragTimer = null;
    if (dragged !== 0) deps.sendDrag({ dy: dragged, done: false });
    dragged = 0;
  };
  const endDrag = (): void => {
    if (dragY === null) return;
    dragY = null;
    sendDragged();
    deps.sendDrag({ dy: 0, done: true });
  };

  const place = (): void => {
    if (!view) return;
    if (siteShown && loaded && latest && !stale) {
      view.setBounds(clampToContent(win, latest.rect));
      view.setVisible(true);
    } else {
      view.setVisible(false);
      endDrag();
    }
  };

  const flush = (): void => {
    const target = view;
    if (!target || !loaded || running) return;
    // JSON only: caption text is data, never part of the script's own source.
    const rows = latest?.rows ?? [];
    const data = JSON.stringify({
      rows,
      compact: latest?.compact ?? false,
      canDetach: latest?.canDetach ?? false,
    });
    if (data === sent) return;
    sent = data;
    running = true;
    void target.webContents
      .executeJavaScript(`window.hbCaptions?.(${data})`)
      .catch(() => undefined)
      .finally(() => {
        if (view !== target) return;
        running = false;
        if (rows.length > 0 && latest) stale = false;
        flush();
        place();
      });
  };

  const drop = (): void => {
    const old = view;
    if (!old) return;
    endDrag();
    view = null;
    if (!win.isDestroyed()) win.contentView.removeChildView(old);
    const contents = old.webContents as WebContentsView['webContents'] | undefined;
    if (contents && !contents.isDestroyed()) contents.close();
  };

  const create = (): void => {
    const created = deps.createView();
    view = created;
    loaded = false;
    running = false;
    sent = null;
    stale = true;
    created.setBackgroundColor('#00000000');
    created.setVisible(false);
    const contents = created.webContents;
    contents.on('did-finish-load', () => {
      if (view !== created) return;
      loaded = true;
      flush();
      place();
    });
    contents.on('did-fail-load', (_event, code, _description, _url, isMainFrame) => {
      if (view !== created || !isMainFrame || code === ERR_ABORTED) return;
      deps.log('captions-load-failed', { code });
      drop();
    });
    contents.on('render-process-gone', (_event, details) => {
      if (view !== created) return;
      deps.log('captions-gone', { reason: details.reason });
      drop(); // made again for the next rows
    });
    contents.on('did-navigate-in-page', (_event, url) => {
      if (view === created && new URL(url).hash.startsWith(CAPTIONS_MOVE_HASH)) deps.detach();
    });
    contents.on('before-mouse-event', (_event, mouse) => {
      if (view !== created) return;
      // The view moves under the mouse while dragged, so only screen positions are usable.
      const y = mouse.globalY;
      if (mouse.type === 'mouseDown') {
        if (mouse.button !== 'left' || y === undefined) return;
        dragY = y;
        dragged = 0;
      } else if (mouse.type === 'mouseMove') {
        if (dragY === null || y === undefined) return;
        // The release can get lost (another window took the mouse).
        const released =
          mouse.button !== 'left' && mouse.modifiers?.includes('leftbuttondown') === false;
        if (released) return endDrag();
        dragged += y - dragY;
        dragY = y;
        dragTimer ??= setTimeout(sendDragged, DRAG_INTERVAL_MS);
      } else if (mouse.type === 'mouseUp') {
        endDrag();
        setTimeout(deps.focusSite, 0); // after this view handled the release
      }
    });
    contents.on('before-input-event', (event) => {
      if (view !== created) return;
      event.preventDefault();
      deps.focusSite();
    });
    win.contentView.addChildView(created);
    void contents.loadURL(deps.url).catch(() => undefined); // did-fail-load reports it
  };

  return {
    set(next) {
      latest = next;
      if (!next) stale = true;
      if (next && !view) create();
      flush();
      place();
    },
    show(next) {
      siteShown = next;
      place();
    },
    raise() {
      // Adding a child that is already there moves it to the top.
      if (view) win.contentView.addChildView(view);
    },
    destroy() {
      drop();
      latest = null;
      siteShown = false;
    },
  };
}
