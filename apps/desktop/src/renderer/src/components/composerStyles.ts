/** One look for every message composer (room chat and direct messages): 44 px controls on one row. */

/** The row: controls share the bottom edge, so they stay put while the input grows. */
export const COMPOSER_ROW = 'flex items-end gap-2';

/** Round icon button, 44 px. Add `ctl-glass` or `ctl-glass-on` next to it. */
export const COMPOSER_BUTTON =
  '!h-11 !w-11 shrink-0 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 disabled:pointer-events-none [&_svg]:size-5';

/** The text box: 44 px for one line (20 px line + 11 px padding + border), then grows to 4 lines (2 in a short window). */
export const COMPOSER_INPUT =
  'field-glass min-h-11 max-h-[104px] short:max-h-16 min-w-0 flex-1 overflow-x-hidden overflow-y-auto !rounded-field !px-3 !py-[11px] text-sm leading-5 focus-visible:outline-2 focus-visible:outline-accent aria-disabled:opacity-50 [scrollbar-width:thin]';
