import { useCallback, useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Shared behaviour of a modal dialog: focus moves in when it opens, Tab stays inside, Escape closes
 * it (handled on the dialog only, never on `window`, so a nested control can claim the key first),
 * and focus returns to whatever opened it when it closes.
 * Spread `props` on the element with role="dialog".
 */
export function useDialog<T extends HTMLElement>(onClose: () => void) {
  const ref = useRef<T>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const root = ref.current;
    if (root) {
      const first = root.querySelector<HTMLElement>('[autofocus],[data-autofocus]');
      (first ?? root.querySelector<HTMLElement>(FOCUSABLE) ?? root).focus();
    }
    return () => {
      if (opener && opener.isConnected) opener.focus();
    };
  }, []);

  const onKeyDown = useCallback((event: ReactKeyboardEvent<T>) => {
    if (event.defaultPrevented) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
      return;
    }
    if (event.key !== 'Tab' || !ref.current) return;
    // A nested dialog is drawn in a portal but its events still bubble here: leave them alone.
    if (event.target instanceof Node && !ref.current.contains(event.target)) return;
    const items = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
      (el) => el.tabIndex >= 0 && !el.closest('[hidden],[inert]'),
    );
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    const current = document.activeElement;
    if (event.shiftKey && (current === first || !ref.current.contains(current))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (current === last || !ref.current.contains(current))) {
      event.preventDefault();
      first.focus();
    }
  }, []);

  return { ref, props: { onKeyDown, tabIndex: -1 } as const };
}
