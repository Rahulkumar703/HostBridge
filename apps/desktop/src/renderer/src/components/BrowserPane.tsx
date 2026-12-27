import { useEffect, useRef, useState } from 'react';
import type { FocusEvent, FormEvent, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import type {
  BrowserBounds,
  BrowserCommand,
  BrowserState,
  CaptionDrag,
  CaptionView,
} from '@hostbridge/shared';
import { useAutoHideBar } from '../hooks/useAutoHideBar';
import { REFUSED_ADDRESS, useOpenAddress } from '../hooks/useOpenAddress';
import { useOverlayOpen } from '../hooks/useOverlayOpen';
import { useReportBounds } from '../hooks/useReportBounds';
import { useChatPasteBar } from './ChatPaste';
import { BrowserHome } from './BrowserHome';
import {
  BackIcon,
  CloseIcon,
  ExpandIcon,
  ExternalLinkIcon,
  ForwardIcon,
  HomeIcon,
  ReloadIcon,
} from './Icons';

export interface BrowserPaneProps {
  state: BrowserState;
  navigate(address: string): Promise<boolean>;
  command(command: BrowserCommand): void;
  setBounds(bounds: BrowserBounds): void;
  /** "Back to call view". Not in the browser's own window: its title bar has the ways out. */
  onClose?(): void;
  /** Moves the browser into a window of its own. */
  onDetach?(): void;
  setCaptions?(captions: CaptionView): void;
  onCaptionDrag?(listener: (drag: CaptionDrag) => void): () => void;
}

const NAV = 'bar-btn w-9 short:w-8';

/** The website's address. What is being typed is never overwritten by a page change. */
function AddressField({
  url,
  navigate,
}: {
  url: string;
  navigate(address: string): Promise<boolean>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const { refused, open, clear } = useOpenAddress(navigate);
  const input = useRef<HTMLInputElement>(null);
  const keepSelection = useRef(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    const address = (draft ?? url).trim();
    if (!address) return;
    void open(address).then((opened) => {
      if (!opened) return;
      setDraft(null);
      input.current?.blur();
    });
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || (draft === null && !refused)) return;
    event.preventDefault();
    event.stopPropagation(); // restores the address only (not the locked view or a tile)
    setDraft(null);
    clear();
    requestAnimationFrame(() => input.current?.select());
  }

  return (
    <form onSubmit={submit} className="relative flex min-w-0 flex-1">
      <input
        ref={input}
        type="text"
        inputMode="url"
        aria-label="Address"
        placeholder="Search or type a web address"
        spellCheck={false}
        autoComplete="off"
        maxLength={2048}
        value={draft ?? url}
        onChange={(event) => {
          setDraft(event.target.value);
          clear();
        }}
        onFocus={(event) => {
          keepSelection.current = true;
          event.target.select();
        }}
        onMouseUp={(event) => {
          // The click that gave focus would otherwise drop the selection again.
          if (keepSelection.current) event.preventDefault();
          keepSelection.current = false;
        }}
        onBlur={() => {
          setDraft(null);
          clear();
        }}
        onKeyDown={onKeyDown}
        className="bar-field h-9 min-w-0 px-3 text-sm short:h-8"
      />
      {/* In the bar itself: anything below it would be under the website. */}
      {refused && (
        <p
          role="alert"
          className="alert-glass absolute inset-0 flex items-center truncate !rounded-full px-3 text-xs"
        >
          {REFUSED_ADDRESS}
        </p>
      )}
    </form>
  );
}

/** A mouse press on a bar button must not leave the focus there: that would hold the bar open. */
function keepFocusOff(event: MouseEvent) {
  if (!(event.target as Element).closest('button')) return;
  event.preventDefault();
  if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
}

/**
 * Browser mode's bar and the empty box the website is drawn over (ADR-0033). The website is a
 * native view above the whole page, so it is hidden while anything must be seen over the box. The
 * bar hides itself to give the website its height.
 */
export function BrowserPane({
  state,
  navigate,
  command,
  setBounds,
  onClose,
  onDetach,
  hidden = false,
  locked = false,
  full = false,
  onToggleFull,
  notice = null,
  subtitlesOn = true,
  captions,
  className = '',
}: BrowserPaneProps & {
  /** Something of the call view covers the box (full-window tile, full-area subtitles). */
  hidden?: boolean;
  /** Locked view: no address bar, and nothing brings it back. */
  locked?: boolean;
  /** The call view fills the window with it (the call view does the layout). */
  full?: boolean;
  onToggleFull?(): void;
  /** Call messages that must not be under the website: a row between the bar and the box. */
  notice?: ReactNode;
  /** Subtitles are on; without them nothing can be sent to ChatGPT. */
  subtitlesOn?: boolean;
  /** The captions over the box; `mirror` while the website covers it. */
  captions?(mirror: boolean): ReactNode;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const covered = useOverlayOpen();
  const chatPaste = useChatPasteBar(state, subtitlesOn);
  const websiteHidden = hidden || covered || !state.open || state.home || state.error !== null;
  useReportBounds(box, websiteHidden, setBounds, full && locked);

  const [hovering, setHovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const noBar = locked || state.fullScreen;
  const shown = useAutoHideBar(
    state.url,
    noBar ? null : state.pointer,
    state.home || state.error !== null || focused || hovering,
  );
  // The mouse is on the website again (the bar may not have seen it leave). For every report, not
  // only a changed value: two quick reports can arrive as one, "inside" both before and after.
  useEffect(() => {
    if (state.pointer === 'inside' || state.pointer === 'bottom') setHovering(false);
  }, [state]);
  useEffect(() => {
    if (!noBar) return;
    setHovering(false);
    setFocused(false);
  }, [noBar]);
  const onBlur = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
  };

  return (
    <section
      aria-label="Browser"
      className={`@container flex min-h-0 min-w-0 flex-1 flex-col gap-1 ${className}`}
    >
      {!state.fullScreen && (
        <div
          hidden={locked}
          data-testid="browser-bar"
          data-shown={shown}
          onMouseEnter={() => setHovering(true)}
          onMouseLeave={() => setHovering(false)}
          onMouseDown={keepFocusOff}
          onFocus={() => setFocused(true)}
          onBlur={onBlur}
          className="shrink-0"
        >
          {!shown && (
            <div
              aria-hidden
              data-testid="browser-bar-strip"
              className="grid h-2 place-items-center"
            >
              {/* An arrow: a short line here looks like a handle that can be dragged. */}
              <svg viewBox="0 0 16 8" className="h-2 w-4 fill-none stroke-muted stroke-2">
                <path d="m3 2 5 4 5-4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          )}
          {/* Hidden from sight only: Tab still reaches it, and that brings it back. */}
          <div className={shown ? 'flex items-center gap-1' : 'sr-only'}>
            <button
              type="button"
              onClick={() => command('back')}
              disabled={!state.canGoBack}
              aria-label="Back"
              title="Back"
              className={NAV}
            >
              <BackIcon />
            </button>
            <button
              type="button"
              onClick={() => command('forward')}
              disabled={!state.canGoForward}
              aria-label="Forward"
              title="Forward"
              className={NAV}
            >
              <ForwardIcon />
            </button>
            <button
              type="button"
              onClick={() => command(state.loading ? 'stop' : 'reload')}
              aria-label={state.loading ? 'Stop loading' : 'Reload'}
              title={state.loading ? 'Stop loading' : 'Reload'}
              className={NAV}
            >
              {state.loading ? <CloseIcon /> : <ReloadIcon />}
            </button>
            <button
              type="button"
              onClick={() => command('home')}
              aria-label="Home page"
              title="Home page"
              className={NAV}
            >
              <HomeIcon />
            </button>
            <AddressField url={state.url} navigate={navigate} />
            {chatPaste.button}
            {onToggleFull && (
              <button
                type="button"
                onClick={onToggleFull}
                aria-label={full ? 'Exit full window' : 'Full window'}
                title={full ? 'Exit full window' : 'Full window'}
                className={NAV}
              >
                <ExpandIcon shrink={full} />
              </button>
            )}
            {onDetach && (
              <button
                type="button"
                onClick={onDetach}
                aria-label="Open in its own window"
                title="Open in its own window"
                className={NAV}
              >
                <ExternalLinkIcon />
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Back to call view"
                title="Back to call view"
                className="bar-btn gap-1.5 px-2.5 text-sm"
              >
                <CloseIcon />
                <span className="@max-2xl:sr-only">Back to call view</span>
              </button>
            )}
          </div>
        </div>
      )}
      {notice}
      {chatPaste.row}
      <div
        ref={box}
        data-testid="browser-box"
        className="relative grid min-h-0 flex-1 place-items-center overflow-hidden"
      >
        {state.home && !state.error && <BrowserHome navigate={navigate} />}
        {state.error && (
          <div role="alert" className="grid justify-items-center gap-2 px-3 text-center">
            <p className="font-semibold">
              {state.error === 'load' ? 'Could not open the page.' : 'The page stopped.'}
            </p>
            <button type="button" onClick={() => command('reload')} className="btn btn-primary">
              {state.error === 'load' ? 'Try again' : 'Reload'}
            </button>
          </div>
        )}
        {captions?.(!websiteHidden)}
      </div>
    </section>
  );
}
