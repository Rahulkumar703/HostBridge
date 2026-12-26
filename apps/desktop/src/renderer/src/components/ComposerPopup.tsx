import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useRegisterOverlay } from '../hooks/useOverlayOpen';
import { COMPOSER_BUTTON } from './composerStyles';

export interface PopupTab {
  id: string;
  label: string;
  icon: ReactNode;
  /** Rendered only while this tab is selected and the popup is open. */
  content(api: { close(): void }): ReactNode;
}

interface ComposerPopupProps {
  /** Accessible name and tooltip of the button that opens the popup. */
  triggerLabel: string;
  triggerIcon: ReactNode;
  tabs: readonly PopupTab[];
  disabled?: boolean;
  /**
   * `wide`: the popup spans the nearest positioned ancestor (the composer block) and sits above
   * it. Otherwise it hangs above its own button.
   */
  wide?: boolean;
}

/**
 * The one popover of every composer: a round button that opens a glass popup with a row of icon
 * tabs (hidden when there is only one tab). Escape or a click outside closes it and Escape
 * returns focus to the button. Tab content decides for itself whether to call `close`.
 */
export function ComposerPopup({
  triggerLabel,
  triggerIcon,
  tabs,
  disabled = false,
  wide = false,
}: ComposerPopupProps) {
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? '');
  const button = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const tabButtons = useRef(new Map<string, HTMLButtonElement>());
  const baseId = useId();
  useRegisterOverlay(open && !disabled);
  const active = tabs.find((t) => t.id === activeId) ?? tabs[0];
  const showTabs = tabs.length > 1;

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    if (showTabs) tabButtons.current.get(activeId)?.focus();
    else box.current?.querySelector<HTMLElement>('input, button')?.focus();
    const onDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
    // Focus moves only when the popup opens, not on every tab change.
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !open) return;
    event.stopPropagation(); // Escape closes only the popup (not a maximized tile)
    setOpen(false);
    button.current?.focus();
  }

  function onTabKeyDown(event: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? (index + 1) % tabs.length
        : event.key === 'ArrowLeft'
          ? (index - 1 + tabs.length) % tabs.length
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    if (next < 0) return;
    event.preventDefault();
    const target = tabs[next];
    if (!target) return;
    setActiveId(target.id);
    tabButtons.current.get(target.id)?.focus();
  }

  const panelId = `${baseId}-panel`;

  return (
    <div className={wide ? '' : 'relative'} onKeyDown={onKeyDown}>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((current) => !current)}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={triggerLabel}
        title={triggerLabel}
        className={`ctl-glass ${COMPOSER_BUTTON}`}
      >
        {triggerIcon}
      </button>
      {open && !disabled && active && (
        <div
          ref={box}
          id={panelId}
          role="dialog"
          aria-label={triggerLabel}
          className={`glass-popover emoji-blur absolute bottom-full z-50 mb-2 flex flex-col gap-2 p-2 ${
            wide ? 'inset-x-0 max-w-[22rem]' : 'right-0 w-max max-w-[calc(100vw-1rem)]'
          }`}
        >
          {showTabs && (
            <div role="tablist" aria-label={triggerLabel} className="flex gap-1">
              {tabs.map((tab, index) => (
                <button
                  key={tab.id}
                  ref={(el) => {
                    if (el) tabButtons.current.set(tab.id, el);
                    else tabButtons.current.delete(tab.id);
                  }}
                  type="button"
                  role="tab"
                  id={`${baseId}-${tab.id}`}
                  aria-selected={tab.id === active.id}
                  aria-controls={panelId}
                  tabIndex={tab.id === active.id ? 0 : -1}
                  aria-label={tab.label}
                  title={tab.label}
                  onClick={() => setActiveId(tab.id)}
                  onKeyDown={(event) => onTabKeyDown(event, index)}
                  className={`grid h-9 w-11 place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent [&_svg]:size-5 ${
                    tab.id === active.id ? 'bg-white/15 text-fg' : 'text-muted hover:bg-white/10'
                  }`}
                >
                  {tab.icon}
                </button>
              ))}
            </div>
          )}
          <div
            role={showTabs ? 'tabpanel' : undefined}
            aria-labelledby={showTabs ? `${baseId}-${active.id}` : undefined}
            className="flex min-w-0 flex-col gap-1"
          >
            {active.content({ close })}
          </div>
        </div>
      )}
    </div>
  );
}
