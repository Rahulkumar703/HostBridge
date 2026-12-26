import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import { useRegisterOverlay } from '../../hooks/useOverlayOpen';
import { MoreIcon } from '../Icons';

export interface MenuItem {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Shown but cannot be chosen; `reason` says why, in words. */
  disabled?: boolean;
  reason?: string;
  tone?: 'danger';
  onSelect(): void;
}

/** Room for a menu of about five items, in pixels: below this it opens upward instead. */
const MENU_ROOM_PX = 260;

function MenuPopup({
  label,
  items,
  up,
  align,
  onChoose,
  onClose,
}: {
  label: string;
  items: readonly MenuItem[];
  up: boolean;
  align: 'start' | 'end';
  onChoose(item: MenuItem): void;
  onClose(): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const why = useId();
  const buttons = () =>
    Array.from(root.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);

  useEffect(() => {
    const all = buttons();
    (all.find((b) => b.getAttribute('aria-disabled') !== 'true') ?? all[0])?.focus();
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) onClose();
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  function onKeyDown(event: ReactKeyboardEvent) {
    const all = buttons();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (index: number) => {
      event.preventDefault();
      all[(index + all.length) % all.length]?.focus();
    };
    switch (event.key) {
      case 'ArrowDown':
        return go(at + 1);
      case 'ArrowUp':
        return go(at < 0 ? -1 : at - 1);
      case 'Home':
        return go(0);
      case 'End':
        return go(all.length - 1);
      case 'Escape':
        // Only the menu closes; a select mode or dialog around it keeps its own Escape.
        event.preventDefault();
        event.stopPropagation();
        return onClose();
      case 'Tab':
        return onClose();
    }
  }

  return (
    <div
      ref={root}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
      className={`glass-popover absolute z-30 grid w-56 gap-0.5 p-1.5 ${up ? 'bottom-full mb-1' : 'top-full mt-1'} ${align === 'end' ? 'right-0' : 'left-10'}`}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          aria-label={item.label}
          aria-describedby={item.disabled && item.reason ? `${why}-${item.id}` : undefined}
          aria-disabled={item.disabled || undefined}
          onClick={() => {
            if (!item.disabled) onChoose(item);
          }}
          className={`flex w-full items-start gap-2.5 rounded-field px-2.5 py-2 text-left text-sm hover:bg-fg/10 focus-visible:bg-fg/10 focus-visible:outline-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-60 [&_svg]:size-4 [&_svg]:shrink-0 ${item.tone === 'danger' ? 'text-danger' : ''}`}
        >
          {item.icon ? <span className="mt-0.5">{item.icon}</span> : null}
          <span className="min-w-0 flex-1">
            <span className="block">{item.label}</span>
            {item.disabled && item.reason ? (
              <span id={`${why}-${item.id}`} className="block text-xs text-muted">
                {item.reason}
              </span>
            ) : null}
          </span>
        </button>
      ))}
    </div>
  );
}

/**
 * The one context menu of the app (messages today). Wraps a row: right-click, Shift+F10 or the
 * ContextMenu key on it, or its visible "more" button (shown on hover and focus), opens a
 * `role=menu` under the row. Arrows, Home, End move, Enter or Space chooses, Escape closes and
 * focus goes back to the "more" button. `disabled` turns the menu off (select mode).
 */
export function ContextMenuHost({
  label,
  moreLabel,
  items,
  disabled = false,
  align,
  moreFirst = false,
  className = '',
  onRowClick,
  children,
  ...rest
}: {
  /** Accessible name of the menu. */
  label: string;
  /** Accessible name of the "more" button. */
  moreLabel: string;
  items: readonly MenuItem[];
  disabled?: boolean;
  /** Which edge of the row the menu lines up with. */
  align: 'start' | 'end';
  /** Put the "more" button before the content (own messages sit on the right). */
  moreFirst?: boolean;
  className?: string;
  /** A click on the row itself (select mode toggles with it). */
  onRowClick?(): void;
  children: ReactNode;
} & { 'data-side'?: string }) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  useRegisterOverlay(open);

  function show() {
    const row = host.current?.getBoundingClientRect();
    const log = host.current?.closest('[role=log]')?.getBoundingClientRect();
    const bottom = Math.min(log?.bottom ?? Infinity, window.innerHeight);
    const top = Math.max(log?.top ?? 0, 0);
    if (row) setUp(bottom - row.bottom < MENU_ROOM_PX && row.top - top > bottom - row.bottom);
    setOpen(true);
  }

  function close() {
    setOpen(false);
    more.current?.focus();
  }

  function onContextMenu(event: ReactMouseEvent) {
    if (disabled) return;
    event.preventDefault();
    show();
  }

  function onKeyDown(event: ReactKeyboardEvent) {
    if (disabled || open) return;
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      show();
    }
  }

  const button = disabled ? null : (
    <button
      ref={more}
      type="button"
      aria-label={moreLabel}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? menuId : undefined}
      onClick={() => (open ? close() : show())}
      className={`ctl-glass mb-1 !h-8 !w-8 shrink-0 self-end transition-opacity focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-4 ${open ? 'opacity-100' : 'opacity-0 group-hover/row:opacity-100'}`}
    >
      <MoreIcon />
    </button>
  );

  return (
    <div
      ref={host}
      onContextMenu={onContextMenu}
      onKeyDown={onKeyDown}
      onClick={onRowClick}
      className={`group/row relative ${className}`}
      {...rest}
    >
      {moreFirst && button}
      {children}
      {!moreFirst && button}
      {open && (
        <div id={menuId}>
          <MenuPopup
            label={label}
            items={items}
            up={up}
            align={align}
            onClose={close}
            onChoose={(item) => {
              // Focus first goes back to the button, so a dialog opened by the item returns here.
              more.current?.focus();
              setOpen(false);
              item.onSelect();
            }}
          />
        </div>
      )}
    </div>
  );
}
