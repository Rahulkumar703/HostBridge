import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import type { SubtitlesApi } from '../hooks/useSubtitles';
import type { SubtitleStatus } from '../subtitles/types';
import { sourceKind, sourceParticipantId } from '../subtitles/types';
import {
  CaptionsIcon,
  CheckIcon,
  ExpandIcon,
  MicIcon,
  PersonIcon,
  ScreenIcon,
  SparkIcon,
} from './Icons';

/** The header control: one button turns subtitles on or off. The sources live in the subtitle panel. */
export function SubtitleToggle({ subtitles }: { subtitles: SubtitlesApi }) {
  if (!subtitles.available) return null;
  const label = subtitles.enabled ? 'Turn subtitles off' : 'Turn subtitles on';
  return (
    <button
      type="button"
      onClick={() => subtitles.setEnabled(!subtitles.enabled)}
      aria-pressed={subtitles.enabled}
      aria-label={label}
      title={label}
      className={`h-11 w-11 ${subtitles.enabled ? 'ctl-glass-on' : 'ctl-glass'}`}
    >
      <CaptionsIcon />
    </button>
  );
}

/** A small round icon switch in the subtitle panel header. */
function SourceToggle({
  label,
  on,
  onChange,
  children,
}: {
  label: string;
  on: boolean;
  onChange(next: boolean): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      aria-pressed={on}
      aria-label={label}
      title={`${label}: ${on ? 'on' : 'off'}`}
      className={`!h-7 !w-7 [&_svg]:size-4 ${on ? 'ctl-glass-on' : 'ctl-glass text-muted hover:text-fg'}`}
    >
      {children}
    </button>
  );
}

/** Panel height in px: a drawer that can be dragged anywhere between these and the full call area. */
const MIN_HEIGHT = 104;
const DEFAULT_HEIGHT = 144;
const KEY_STEP = 32;

/** The tallest the drawer can be: the call area minus what sits below it (the control bar). */
function panelMax(section: HTMLElement | null): number {
  const parent = section?.parentElement;
  if (!section || !parent) return DEFAULT_HEIGHT;
  let below = 0;
  for (let el = section.nextElementSibling; el; el = el.nextElementSibling) {
    below += (el as HTMLElement).offsetHeight || 0;
  }
  return Math.max(MIN_HEIGHT, parent.clientHeight - below - 8);
}

/**
 * Colours of the speakers. One participant keeps one colour for the microphone and a second,
 * fixed one for a shared screen's sound (palette 0 to 3 for voices, 4 to 7 for shared screens).
 * Assigned in order of first appearance, so people in a call get different colours.
 */
export function useSpeakerColors(): (sourceId: string) => number {
  const known = useRef(new Map<string, number>());
  return useCallback((sourceId: string) => {
    const person = sourceParticipantId(sourceId);
    let index = known.current.get(person);
    if (index === undefined) {
      index = known.current.size % 4;
      known.current.set(person, index);
    }
    return sourceKind(sourceId) === 'share' ? index + 4 : index;
  }, []);
}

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
  onFullChange,
}: {
  /** Called with true while the drawer fills the whole call area. */
  onFullChange?(full: boolean): void;
  subtitles: SubtitlesApi;
  nameOf(sourceId: string): string;
  /** The room code pill, shown in the header when the call view has no other place for it. */
  codePill?: ReactNode;
  className?: string;
}) {
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; px: number; max: number } | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [faded, setFaded] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const listRef = useRef<HTMLUListElement>(null);
  const stick = useRef(true);
  const colorOf = useSpeakerColors();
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

  // Tell the call view when the drawer fills the call area, so it can hide the tiles and sidebar.
  useEffect(() => {
    const isFull =
      subtitles.enabled && height > DEFAULT_HEIGHT && height >= panelMax(sectionRef.current) - 4;
    onFullChange?.(isFull);
  }, [height, subtitles.enabled, onFullChange]);
  useEffect(() => () => onFullChange?.(false), [onFullChange]);

  if (!subtitles.enabled) return null;

  const copyLine = (id: number) => {
    void subtitles.copyLine(id).then((ok) => {
      if (!ok) return;
      setCopiedId(id);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopiedId(null), 1500);
    });
  };
  /** The tallest the drawer can be: the call area minus what sits below it (the control bar). */
  const maxHeight = (): number => panelMax(sectionRef.current);
  const clamp = (value: number, max: number) =>
    Math.round(Math.min(max, Math.max(MIN_HEIGHT, value)));
  const full = height >= maxHeight() - 4 && height > DEFAULT_HEIGHT;
  const onKeyDown = (event: ReactKeyboardEvent) => {
    const max = maxHeight();
    const next: Record<string, number> = {
      ArrowUp: height + KEY_STEP,
      ArrowDown: height - KEY_STEP,
      Home: MIN_HEIGHT,
      End: max,
    };
    const target = next[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setHeight(clamp(target, max));
  };
  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    const panel = sectionRef.current;
    if (!panel) return;
    drag.current = { y: event.clientY, px: panel.getBoundingClientRect().height, max: maxHeight() };
    setDragging(true);
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;
    setHeight(clamp(start.px + (start.y - event.clientY), start.max));
  };
  const onDragEnd = () => {
    drag.current = null;
    setDragging(false);
  };
  const toggleFull = () => setHeight(full ? DEFAULT_HEIGHT : maxHeight());
  const note = describeSubtitleStatus(subtitles.status);
  const failed = subtitles.status.state === 'error';

  return (
    <section
      ref={(el) => {
        sectionRef.current = el;
        // Set through the CSSOM (CSP-safe, no inline style attribute); the class below animates it.
        el?.style.setProperty('height', `${height}px`);
      }}
      aria-label="Subtitles"
      className={`glass relative flex max-h-full min-h-[6.5rem] shrink-0 flex-col gap-1 overflow-hidden rounded-card px-3 py-2 ${dragging ? '' : 'transition-[height] duration-300 ease-out'} ${className}`}
    >
      {/* Drag (or arrow keys) to resize; double-click puts the default height back. */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize subtitles"
        aria-valuemin={MIN_HEIGHT}
        aria-valuemax={maxHeight()}
        aria-valuenow={height}
        tabIndex={0}
        onKeyDown={onKeyDown}
        onPointerDown={onDragStart}
        onPointerMove={onDragMove}
        onPointerUp={onDragEnd}
        onPointerCancel={onDragEnd}
        onDoubleClick={() => setHeight(DEFAULT_HEIGHT)}
        title="Drag to resize, double-click to reset"
        className="group absolute inset-x-8 top-0 z-10 grid h-3 cursor-row-resize touch-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span aria-hidden className="h-1 w-10 rounded-full bg-line group-hover:bg-muted" />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 pt-1">
        <p role="status" className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
          <span aria-hidden className="dot" />
          Subtitles on
          {subtitles.status.state === 'on' && subtitles.status.engine === 'cloud' && (
            <span className="pill-glass ml-1 border-warn text-warn">Cloud · AssemblyAI</span>
          )}
          {note && (
            <span
              role={failed ? 'alert' : undefined}
              className={`truncate font-normal ${failed ? 'text-warn' : 'text-muted'}`}
            >
              {' '}
              · {note}
            </span>
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {codePill}
          {/* What gets subtitles: people's voices (person icon) and shared screen sound. */}
          <SourceToggle
            label="People's voices"
            on={subtitles.voices}
            onChange={subtitles.setVoices}
          >
            <PersonIcon />
          </SourceToggle>
          <SourceToggle
            label="Shared screen sound"
            on={subtitles.shareSound}
            onChange={subtitles.setShareSound}
          >
            <ScreenIcon />
          </SourceToggle>
          <button
            type="button"
            onClick={toggleFull}
            aria-label={full ? 'Shrink subtitles' : 'Expand subtitles to the full call area'}
            title={full ? 'Shrink subtitles' : 'Expand subtitles'}
            className="ctl-glass !h-6 !w-6 text-muted hover:text-fg [&_svg]:size-3.5"
          >
            <ExpandIcon shrink={full} />
          </button>
          <button
            type="button"
            onClick={() => subtitles.setEnabled(false)}
            className="btn-secondary-glass !px-2 !py-0.5 !text-xs !font-medium text-muted hover:text-fg"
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
          const kind = sourceKind(line.sourceId);
          const ai = kind === 'ai';
          const tone = ai ? 'text-accent' : `sub-c${colorOf(line.sourceId)}`;
          const mark = subtitles.autoCopiedId === line.id;
          return (
            <li key={line.id} className={`flex gap-2 ${same ? '' : 'mt-2 first:mt-0'}`}>
              {/* A chat-style speaker badge on the first line of each run: mic or shared screen. */}
              <span
                aria-hidden
                className={`${tone} mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-white/10 [&_svg]:size-4 ${same ? 'invisible' : ''}`}
              >
                {ai ? <SparkIcon /> : kind === 'share' ? <ScreenIcon /> : <MicIcon />}
              </span>
              <div className="min-w-0 flex-1">
                {!same && (
                  <p className={`${tone} text-xs leading-tight font-semibold`}>
                    {nameOf(line.sourceId)}
                    <span className="font-normal text-muted">
                      {' '}
                      · {ai ? 'answer' : kind === 'share' ? 'shared screen' : 'microphone'}
                    </span>
                  </p>
                )}
                {line.final ? (
                  <button
                    type="button"
                    onClick={() => copyLine(line.id)}
                    title="Click to copy this line"
                    className="flex w-full items-start gap-2 rounded-field px-1 text-left text-lg leading-snug break-words text-fg transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    <span className="min-w-0 flex-1">{line.text}</span>
                    {copiedId === line.id ? (
                      <span className="pill-glass inline-flex shrink-0 items-center gap-1 px-2 text-xs text-fg [&_svg]:h-3 [&_svg]:w-3">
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
                  <p className="px-1 text-lg leading-snug break-words text-fg opacity-70">
                    {line.text}
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {!atBottom && lines.length > 0 && (
        <button
          type="button"
          onClick={jump}
          className="pill-glass absolute right-3 bottom-2 px-2 py-0.5 text-xs"
        >
          Jump to latest
        </button>
      )}
    </section>
  );
}
