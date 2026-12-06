import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { SubtitlesApi } from '../hooks/useSubtitles';
import type { SubtitleStatus } from '../subtitles/types';
import { CaptionsIcon, CheckIcon } from './Icons';

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange(next: boolean): void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <span id={id} className="text-sm">
        {label}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={id}
        onClick={() => onChange(!checked)}
        className={`flex h-6 shrink-0 items-center rounded-full border px-2 text-xs font-semibold transition ${
          checked
            ? 'border-transparent bg-accent text-accent-ink'
            : 'border-line bg-surface-2 text-muted'
        }`}
      >
        {checked ? 'On' : 'Off'}
      </button>
    </div>
  );
}

/** The header control: one button turns subtitles on or off, a second opens the two switches. */
export function SubtitleToggle({ subtitles }: { subtitles: SubtitlesApi }) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  if (!subtitles.available) return null;
  const label = subtitles.enabled ? 'Turn subtitles off' : 'Turn subtitles on';
  return (
    <div ref={rootRef} className="relative flex items-center gap-1">
      <button
        type="button"
        onClick={() => subtitles.setEnabled(!subtitles.enabled)}
        aria-pressed={subtitles.enabled}
        aria-label={label}
        title={label}
        className={`ctl h-11 w-11 ${subtitles.enabled ? 'ctl-on' : ''}`}
      >
        <CaptionsIcon />
      </button>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls={popoverId}
        aria-label="Subtitle sources"
        title="Subtitle sources"
        className="grid h-6 w-5 place-items-center rounded-full text-muted transition hover:text-fg"
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M7 10l5 5 5-5" />
        </svg>
      </button>
      {open && (
        <div
          id={popoverId}
          role="group"
          aria-label="Subtitle sources"
          className="card absolute top-full right-0 z-50 mt-2 grid w-60 gap-2 p-3"
        >
          <Switch
            label="Shared screen sound"
            checked={subtitles.shareSound}
            onChange={subtitles.setShareSound}
          />
          <Switch
            label="People's voices"
            checked={subtitles.voices}
            onChange={subtitles.setVoices}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Panel heights in rem, smallest (about 2 lines) to largest; the panel is also capped at 45% of the
 * call area. Written out as classes so Tailwind sees them (no inline styles under the CSP).
 */
const LEVELS = [6.5, 9, 12, 16, 20, 26] as const;
const LEVEL_CLASS = [
  'h-[6.5rem]',
  'h-[9rem] short:h-[7.5rem]',
  'h-[12rem]',
  'h-[16rem]',
  'h-[20rem]',
  'h-[26rem]',
] as const;
const DEFAULT_LEVEL = 1;

/** One short plain sentence for each state that is not "on". */
export function describeSubtitleStatus(status: SubtitleStatus): string | null {
  switch (status.state) {
    case 'downloading':
      return `Downloading subtitle model… ${Math.round(Math.min(100, Math.max(0, status.percent)))}%`;
    case 'loading':
      return 'Getting subtitles ready…';
    case 'error':
      return 'Subtitles stopped. Turn them off and on to try again.';
    case 'on':
      return status.message?.trim() || null;
    default:
      return null;
  }
}

/**
 * The fixed-height panel docked above the control bar (it takes its own space, so the video
 * shrinks instead of being covered): an always-visible "Subtitles on" indicator with a stop
 * button, the engine status, and a scrolling list. A finished line is copied automatically; each line is a button that copies it again. The newest line
 * is at the bottom and the list follows it unless the reader scrolled up.
 */
export function SubtitleBar({
  subtitles,
  nameOf,
  codePill = null,
  className = '',
}: {
  subtitles: SubtitlesApi;
  nameOf(sourceId: string): string;
  /** The room code pill, shown in the header when the call view has no other place for it. */
  codePill?: ReactNode;
  className?: string;
}) {
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [level, setLevel] = useState(DEFAULT_LEVEL);
  const drag = useRef<{ y: number; px: number } | null>(null);
  const [faded, setFaded] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const listRef = useRef<HTMLUListElement>(null);
  const stick = useRef(true);
  useEffect(() => () => clearTimeout(timer.current), []);
  const lines = subtitles.lines;

  // Follow the newest text unless the reader scrolled up.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    if (stick.current) list.scrollTop = list.scrollHeight;
    setFaded(list.scrollTop > 2);
  }, [lines]);

  const onScroll = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const near = list.scrollHeight - list.scrollTop - list.clientHeight < 8;
    stick.current = near;
    setAtBottom(near);
    setFaded(list.scrollTop > 2);
  }, []);
  const jump = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    stick.current = true;
    list.scrollTop = list.scrollHeight;
    setAtBottom(true);
    setFaded(list.scrollTop > 2);
  }, []);

  if (!subtitles.enabled) return null;

  const copyLine = (id: number) => {
    void subtitles.copyLine(id).then((ok) => {
      if (!ok) return;
      setCopiedId(id);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopiedId(null), 1500);
    });
  };
  const clamp = (value: number) => Math.min(LEVELS.length - 1, Math.max(0, value));
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const next: Record<string, number> = {
      ArrowUp: level + 1,
      ArrowDown: level - 1,
      Home: 0,
      End: LEVELS.length - 1,
    };
    const target = next[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setLevel(clamp(target));
  };
  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    const panel = event.currentTarget.parentElement;
    if (!panel) return;
    drag.current = { y: event.clientY, px: panel.getBoundingClientRect().height };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const wanted = (start.px + (start.y - event.clientY)) / rem;
    let best = 0;
    LEVELS.forEach((level_, index) => {
      if (Math.abs(level_ - wanted) < Math.abs((LEVELS[best] ?? 0) - wanted)) best = index;
    });
    setLevel(best);
  };
  const note = describeSubtitleStatus(subtitles.status);
  const failed = subtitles.status.state === 'error';

  return (
    <section
      aria-label="Subtitles"
      className={`card relative flex max-h-[45%] shrink-0 flex-col gap-1 rounded-card px-3 py-2 ${LEVEL_CLASS[level]} ${className}`}
    >
      {/* Drag (or arrow keys) to resize; double-click puts the default height back. */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize subtitles"
        aria-valuemin={0}
        aria-valuemax={LEVELS.length - 1}
        aria-valuenow={level}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => setLevel(DEFAULT_LEVEL)}
        title="Drag to resize, double-click to reset"
        className="group absolute inset-x-8 -top-1 z-10 grid h-3 cursor-row-resize touch-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span aria-hidden className="h-1 w-10 rounded-full bg-line group-hover:bg-muted" />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2">
        <p role="status" className="flex items-center gap-1.5 text-xs font-semibold">
          <span aria-hidden className="dot" />
          Subtitles on
          {subtitles.status.state === 'on' && subtitles.status.engine === 'cloud' && (
            <span className="pill ml-1 border-warn text-warn">Cloud · AssemblyAI</span>
          )}
          {note && (
            <span
              role={failed ? 'alert' : undefined}
              className={`font-normal ${failed ? 'text-warn' : 'text-muted'}`}
            >
              {' '}
              · {note}
            </span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {codePill}
          <button
            type="button"
            onClick={() => subtitles.setEnabled(false)}
            className="rounded-full border border-line px-2 py-0.5 text-xs text-muted transition hover:text-fg"
          >
            Stop
          </button>
        </div>
      </div>
      {subtitles.status.state === 'on' && (
        <p className="flex shrink-0 items-center gap-1.5 text-xs text-muted">
          {subtitles.listening.length > 0 ? (
            <>
              <span aria-hidden className="dot animate-pulse" />
              Listening… {subtitles.listening.map(nameOf).join(', ')}
            </>
          ) : (
            lines.length === 0 && <>Waiting for speech</>
          )}
        </p>
      )}
      <ul
        ref={listRef}
        onScroll={onScroll}
        aria-label="Subtitle lines"
        tabIndex={0}
        className={`sub-scroll min-h-0 flex-1 overflow-y-auto ${faded ? 'sub-fade' : ''} ${lines.length === 0 ? 'hidden' : ''}`}
      >
        {lines.map((line, index) => {
          const same = index > 0 && lines[index - 1]?.sourceId === line.sourceId;
          const text = (
            <>
              {!same && <span className="font-semibold">{nameOf(line.sourceId)}: </span>}
              {line.text}
            </>
          );
          const mark = subtitles.autoCopiedId === line.id;
          return (
            <li key={line.id} className={same ? '' : 'mt-0.5'}>
              {line.final ? (
                <button
                  type="button"
                  onClick={() => copyLine(line.id)}
                  title="Click to copy this line"
                  className={`sub-c${line.color} flex w-full items-start gap-2 rounded-field px-1 text-left text-xl leading-snug break-words transition hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-accent`}
                >
                  <span className="min-w-0 flex-1">{text}</span>
                  {copiedId === line.id ? (
                    <span className="pill inline-flex shrink-0 items-center gap-1 px-2 text-xs text-fg [&_svg]:h-3 [&_svg]:w-3">
                      <CheckIcon />
                      <span aria-live="polite">Copied</span>
                    </span>
                  ) : (
                    mark && (
                      <span className="shrink-0 pt-1 text-xs text-muted">
                        <span aria-hidden>• </span>Auto-copied
                      </span>
                    )
                  )}
                </button>
              ) : (
                <p
                  className={`sub-c${line.color} px-1 text-xl leading-snug break-words opacity-70`}
                >
                  {text}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      {!atBottom && lines.length > 0 && (
        <button
          type="button"
          onClick={jump}
          className="pill absolute right-3 bottom-2 px-2 py-0.5 text-xs shadow-raised"
        >
          Jump to latest
        </button>
      )}
    </section>
  );
}
