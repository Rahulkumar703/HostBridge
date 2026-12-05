import { useCallback, type KeyboardEvent } from 'react';

/**
 * Arrow keys, Home and End for a tablist (WAI-ARIA tabs pattern). Pair with roving tabIndex:
 * only the selected tab has tabIndex 0. `ids` is the tab order; moving selects and focuses the tab.
 * `domId` maps a tab id to its element id.
 */
export function useTabKeys<T extends string>(
  ids: readonly T[],
  current: T,
  select: (id: T) => void,
  domId: (id: T) => string,
  horizontal = true,
) {
  return useCallback(
    (event: KeyboardEvent) => {
      const index = ids.indexOf(current);
      const next = horizontal ? 'ArrowRight' : 'ArrowDown';
      const prev = horizontal ? 'ArrowLeft' : 'ArrowUp';
      let target = -1;
      if (event.key === next || (!horizontal && event.key === 'ArrowRight')) {
        target = (index + 1) % ids.length;
      } else if (event.key === prev || (!horizontal && event.key === 'ArrowLeft')) {
        target = (index - 1 + ids.length) % ids.length;
      } else if (event.key === 'Home') target = 0;
      else if (event.key === 'End') target = ids.length - 1;
      const id = ids[target];
      if (id === undefined) return;
      event.preventDefault();
      select(id);
      document.getElementById(domId(id))?.focus();
    },
    [ids, current, select, domId, horizontal],
  );
}
