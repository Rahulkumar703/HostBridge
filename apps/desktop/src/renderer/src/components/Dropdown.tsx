import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';

export interface DropdownOption {
  id: string;
  label: string;
  /** Shown but cannot be chosen. */
  disabled?: boolean;
}

interface DropdownProps {
  label: string;
  value: string;
  options: DropdownOption[];
  onChange(id: string): void;
}

/** Matches the popup's max-h-56 (14rem). */
const POPUP_MAX_PX = 224;

function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={`h-4 w-4 shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

/**
 * The app's own dropdown (a listbox), used instead of the browser's select so it matches the
 * design everywhere. Keyboard: arrows, Home, End, Enter, Space, Escape. Click outside closes it.
 */
export function Dropdown({ label, value, options, onChange }: DropdownProps) {
  const uid = useId();
  const labelId = `${uid}-label`;
  const buttonId = `${uid}-button`;
  const listId = `${uid}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [up, setUp] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  const selectedIndex = Math.max(
    0,
    options.findIndex((option) => option.id === value),
  );
  const selected = options[selectedIndex];

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  useEffect(() => {
    if (open)
      document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active, listId]);

  function openList() {
    // One measurement at open time: flip upward when the list would not fit before the bottom
    // edge of the dialog (or window) and there is more room above.
    const button = root.current?.querySelector('button');
    if (button) {
      const rect = button.getBoundingClientRect();
      const bounds = button.closest('[role="dialog"]')?.getBoundingClientRect();
      const bottom = Math.min(bounds?.bottom ?? Infinity, window.innerHeight);
      const top = Math.max(bounds?.top ?? 0, 0);
      const needed = Math.min(options.length * 40 + 12, POPUP_MAX_PX) + 8;
      setUp(bottom - rect.bottom < needed && rect.top - top > bottom - rect.bottom);
    }
    setActive(selectedIndex);
    setOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (option?.disabled) return;
    if (option) onChange(option.id);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
        event.preventDefault();
        openList();
      }
      return;
    }
    const last = options.length - 1;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setActive((index) => Math.min(last, index + 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        setActive((index) => Math.max(0, index - 1));
        break;
      case 'Home':
        event.preventDefault();
        setActive(0);
        break;
      case 'End':
        event.preventDefault();
        setActive(last);
        break;
      case 'Enter':
      case ' ':
        event.preventDefault();
        choose(active);
        break;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation(); // closes the list only, not the dialog around it
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
    }
  }

  return (
    <div ref={root} className="relative grid gap-2 short:gap-1" onKeyDown={onKeyDown}>
      <span id={labelId} className="label">
        {label}
      </span>
      <button
        type="button"
        id={buttonId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-labelledby={`${labelId} ${buttonId}`}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : openList())}
        className="field-glass flex items-center justify-between gap-3 text-left"
      >
        <span className="truncate">{selected?.label ?? ''}</span>
        <Chevron open={open} />
      </button>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-labelledby={labelId}
          className={`glass-popover absolute right-0 left-0 z-50 max-h-56 overflow-x-hidden overflow-y-auto p-1.5 [scrollbar-width:none] ${up ? 'bottom-full mb-2' : 'top-full mt-2'}`}
        >
          {options.map((option, index) => (
            <li
              key={option.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={option.id === value}
              aria-disabled={option.disabled || undefined}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(index)}
              className={`flex items-center justify-between gap-3 rounded-field px-3 py-2 ${option.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} ${index === active ? 'bg-white/10' : ''} ${option.id === value ? 'text-accent' : ''}`}
            >
              <span className="truncate">{option.label}</span>
              {option.id === value && <span aria-hidden>✓</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
