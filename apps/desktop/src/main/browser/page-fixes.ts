import type { WebContents } from 'electron';

/**
 * A website's `-webkit-app-region: drag` areas make Windows treat clicks there as title bar drags
 * (ChatGPT's sidebar button could not be clicked). Websites never move this window.
 */
export const NO_DRAG_CSS = '*{-webkit-app-region:no-drag !important}';
export const MAX_PINCH_ZOOM = 5;

/** What every document of the website view and its pop-ups needs. */
export function fixPage(contents: WebContents): void {
  const ignore = (): void => undefined; // the page may be gone already
  const apply = (): void => {
    void contents.insertCSS(NO_DRAG_CSS, { cssOrigin: 'user' }).catch(ignore);
    // Pinch zoom is off by default, and a navigation may bring a new process.
    void contents.setVisualZoomLevelLimits(1, MAX_PINCH_ZOOM).catch(ignore);
  };
  contents.on('did-navigate', apply); // each main frame commit, as early as possible
  contents.on('dom-ready', apply); // again, in case the commit was too early for the style
}
