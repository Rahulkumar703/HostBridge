import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { describeFailure, type FailureText } from '@hostbridge/shared';
import type { AnswerCard, AnswerStatus } from '../hooks/useAnswers';
import { ProblemRow } from './ProblemRow';
import type { SubtitlesApi } from '../hooks/useSubtitles';
import type { SubtitleStatus } from '../subtitles/types';
import { sourceKind, sourceParticipantId } from '../subtitles/types';
import { buildTimeline } from '../subtitles/timeline';
import { computePanelMax, followPanelMax, MIN_PANEL_HEIGHT } from '../subtitles/panelHeight';
import {
  groupUnits,
  pickUnit,
  planScroll,
  SUBTITLES_QUESTION_NAV,
  type QuestionDirection,
} from '../subtitles/questionUnits';
import { AnswerEntry } from './AnswerEntry';
import {
  CaptionsIcon,
  CheckIcon,
  ExpandIcon,
  MicIcon,
  PersonIcon,
  ScreenIcon,
  SparkIcon,
  CloudIcon,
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
  disabled = false,
  children,
}: {
  label: string;
  disabled?: boolean;
  on: boolean;
  onChange(next: boolean): void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!on)}
      disabled={disabled}
      aria-pressed={on && !disabled}
      aria-label={label}
      title={disabled ? `${label}: off in Settings` : `${label}: ${on ? 'on' : 'off'}`}
      className={`!h-7 !w-7 [&_svg]:size-4 ${disabled ? 'ctl-glass opacity-40' : on ? 'ctl-glass-on' : 'ctl-glass text-muted hover:text-fg'}`}
    >
      {children}
    </button>
  );
}

const NO_ANSWERS: readonly AnswerCard[] = [];

/** Fired on `window` (by the answer shortcut) so the subtitle list scrolls to its newest entry. */
export const SUBTITLES_JUMP_LATEST = 'hostbridge:subtitles-jump-latest';

/** Panel height in px: a drawer that can be dragged anywhere between these and the full call area. */
const MIN_HEIGHT = MIN_PANEL_HEIGHT;
const DEFAULT_HEIGHT = 144;
const KEY_STEP = 32;
/** The last chosen drawer height (a number only) is kept here, so it comes back after hide and show. */
export const SUBTITLE_HEIGHT_KEY = 'hostbridge.subtitleHeight';

function loadHeight(): number {
  try {
    const raw = window.localStorage.getItem(SUBTITLE_HEIGHT_KEY);
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? Math.round(Math.max(MIN_HEIGHT, value)) : DEFAULT_HEIGHT;
  } catch {
    return DEFAULT_HEIGHT;
  }
}

function saveHeight(value: number): void {
  try {
    window.localStorage.setItem(SUBTITLE_HEIGHT_KEY, String(value));
  } catch {
    // Storage may be blocked; the height just is not remembered.
  }
}

/** The tallest the drawer can be: the call area minus what sits below it (the control bar). */
function panelMax(section: HTMLElement | null): number {
  const node = panelNode(section);
  const parent = node?.parentElement;
  if (!node || !parent) return DEFAULT_HEIGHT;
  let below = 0;
  for (let el = node.nextElementSibling; el; el = el.nextElementSibling) {
    below += (el as HTMLElement).offsetHeight || 0;
  }
  return computePanelMax(parent.clientHeight, below);
}

/** Skip wrappers with display:contents (the lock wrapper): they have no box of their own. */
function panelNode(section: HTMLElement | null): HTMLElement | null {
  let node: HTMLElement | null = section;
  while (node?.parentElement && getComputedStyle(node.parentElement).display === 'contents') {
    node = node.parentElement;
  }
  return node;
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

/** Words for a global answering problem: from its kind when main sent one, else its plain message. */
function answerProblemText(problem: AnswerStatus): FailureText | null {
  if (problem.state !== 'unavailable') return null;
  if (problem.kind) {
    return describeFailure({
      kind: problem.kind,
      ...(problem.provider ? { provider: problem.provider } : {}),
      ...(problem.retryMinutes !== undefined ? { retryMinutes: problem.retryMinutes } : {}),
    });
  }
  return {
    message: problem.message?.trim() || describeFailure({ kind: 'unknown' })!.message,
    action: 'none',
  };
}

/** One short plain sentence for each state that is not "on". */
export function describeSubtitleStatus(status: SubtitleStatus): string | null {
  switch (status.state) {
    case 'downloading':
      return `Downloading subtitle model… ${Math.round(Math.min(100, Math.max(0, status.percent)))}%`;
    case 'loading':
      return 'Getting subtitles ready…';
    case 'error':
      return null; // shown as a problem row inside the box, in plain words
    case 'on':
      return status.message?.trim() || null;
    default:
      return null;
  }
}

/**
 * The fixed-height panel docked above the control bar (it takes its own space, so the video
 * shrinks instead of being covered): an always-visible "Subtitles on" indicator with a stop
 * button, the engine status, and a scrolling list. Each finished line is a button that copies it (it is copied on its own only when the user turned that on). The newest line
 * is at the bottom and the list follows it unless the reader scrolled up.
 */
export function SubtitleBar({
  subtitles,
  nameOf,
  codePill = null,
  className = '',
  onFullChange,
  onAnswer,
  scrollToLatest = false,
  answerBusy = false,
  answerList,
  answerProblem = null,
  onOpenSettings,
  onCancelAnswer,
  onCopyAnswer,
  peopleAllowed = true,
  screenAllowed = true,
}: {
  /** AI answers, shown inside the list right after the line they followed. */
  answerList?: readonly AnswerCard[];
  /** A global answering problem (no keys, every key used up), shown as a row at the top of the box. */
  answerProblem?: AnswerStatus | null;
  /** When given, problems that settings can fix get an "Open ... settings" button. */
  onOpenSettings?(tab: 'ai' | 'apis' | 'subtitles'): void;
  onCancelAnswer?(id: string): void;
  /** Copies an answer's text; true when it worked. */
  onCopyAnswer?(text: string): Promise<boolean>;
  /** False when Settings has turned off every voice source (others and mine): the switch is off. */
  peopleAllowed?: boolean;
  /** False when Settings has turned off every screen sound source (others and mine). */
  screenAllowed?: boolean;
  /** Set only while answering is on: shows "Answer this" on each finished line of another person. */
  onAnswer?(lineId: string): void;
  /** Keep the list at the newest line or answer even after the reader scrolled up (a preference). */
  scrollToLatest?: boolean;
  /** An answer is streaming: the "Answer this" buttons wait. */
  answerBusy?: boolean;
  /** Called with true while the drawer fills the whole call area. */
  onFullChange?(full: boolean): void;
  subtitles: SubtitlesApi;
  nameOf(sourceId: string): string;
  /** The room code pill, shown in the header when the call view has no other place for it. */
  codePill?: ReactNode;
  className?: string;
}) {
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [height, setHeight] = useState(loadHeight);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ y: number; px: number; max: number } | null>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const [faded, setFaded] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const listRef = useRef<HTMLUListElement>(null);
  const stick = useRef(true);
  const pinScrolled = useRef<string | null>(null);
  const colorOf = useSpeakerColors();
  useEffect(() => () => clearTimeout(timer.current), []);
  const lines = subtitles.lines;
  const answered = answerList ?? NO_ANSWERS;
  const items = useMemo(() => buildTimeline(lines, answered), [lines, answered]);
  const segments = useMemo(() => groupUnits(items), [items]);
  const indexOf = useMemo(() => new Map(items.map((item, i) => [item.key, i])), [items]);
  // The newest question unit stays pinned (question at the top) until the reader moves on.
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  const pinned = useRef<string | null>(null);
  const lastUnit = useRef<string | null>(null);
  const setPin = useCallback((key: string | null) => {
    pinned.current = key;
    setPinnedKey(key);
  }, []);

  // The one live region (the header status) says "Answer ready" once per answer and "Copied".
  const [announce, setAnnounce] = useState('');
  const announceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const said = useRef(new Set<string>());
  useEffect(() => () => clearTimeout(announceTimer.current), []);
  const say = useCallback((message: string) => {
    setAnnounce(message);
    clearTimeout(announceTimer.current);
    announceTimer.current = setTimeout(() => setAnnounce(''), 2500);
  }, []);
  useEffect(() => {
    for (const card of answered) {
      if (card.state !== 'done' || said.current.has(card.id)) continue;
      said.current.add(card.id);
      say('Answer ready');
    }
  }, [answered, say]);

  /** Scrolls the list so the unit with this key starts at the top. */
  const scrollToUnit = useCallback((key: string) => {
    const list = listRef.current;
    const el = list?.querySelector<HTMLElement>(`[data-unit="${CSS.escape(key)}"]`);
    if (list && el) list.scrollTop = el.offsetTop;
  }, []);

  // Follow the newest text unless the reader scrolled up (or always, when the user chose that).
  // A new question unit is pinned with its question at the top and is NOT followed to the bottom
  // while its answer streams (planScroll decides; the reader scrolls down by hand).
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const newest = [...segments].reverse().find((seg) => seg.unit)?.key ?? null;
    const inList = (key: string | null) =>
      key !== null && !!list.querySelector(`[data-unit="${CSS.escape(key)}"]`);
    const plan = planScroll({
      newestUnit: newest,
      previousNewest: lastUnit.current,
      pinned: pinned.current,
      pinScrolled: pinScrolled.current,
      stick: stick.current,
      scrollToLatest,
      pinnedInList: inList(pinned.current) || inList(newest),
    });
    lastUnit.current = newest;
    if (plan.pin !== pinned.current) setPin(plan.pin);
    if (plan.scroll === 'unit' && plan.pin) {
      pinScrolled.current = plan.pin;
      scrollToUnit(plan.pin);
    } else if (plan.scroll === 'bottom') {
      list.scrollTop = list.scrollHeight;
    }
    setFaded(list.scrollTop > 2);
  }, [items, segments, scrollToLatest, setPin, scrollToUnit]);

  // After the pinned unit got its full height, put its question at the top.
  useLayoutEffect(() => {
    if (pinnedKey) scrollToUnit(pinnedKey);
  }, [pinnedKey, scrollToUnit]);

  const onScroll = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const near = list.scrollHeight - list.scrollTop - list.clientHeight < 8;
    // A pinned unit keeps following off: the reader sees it from its question.
    const key = pinned.current;
    const el = key ? list.querySelector<HTMLElement>(`[data-unit="${CSS.escape(key)}"]`) : null;
    const atPinTop = el !== null && Math.abs(el.offsetTop - list.scrollTop) < 8;
    stick.current = key ? atPinTop : near;
    setAtBottom(key ? atPinTop : near);
    setFaded(list.scrollTop > 2);
  }, []);
  const jump = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    stick.current = true;
    // Go to the newest question's top (its answer below it); plain lines go to the end.
    const newest = lastUnit.current;
    if (newest && list.querySelector(`[data-unit="${CSS.escape(newest)}"]`)) {
      pinScrolled.current = newest;
      setPin(newest);
      scrollToUnit(newest);
    } else {
      pinScrolled.current = null;
      if (pinned.current) setPin(null);
      list.scrollTop = list.scrollHeight;
    }
    setAtBottom(true);
    setFaded(list.scrollTop > 2);
  }, [setPin, scrollToUnit]);

  // The answer shortcut asks the list to show the newest entry.
  useEffect(() => {
    window.addEventListener(SUBTITLES_JUMP_LATEST, jump);
    return () => window.removeEventListener(SUBTITLES_JUMP_LATEST, jump);
  }, [jump]);

  // The question keys: previous and next question unit (see navigateQuestion).
  useEffect(() => {
    const go = (event: Event) => {
      const list = listRef.current;
      if (!list) return;
      const direction = (event as CustomEvent<QuestionDirection>).detail;
      const units = Array.from(list.querySelectorAll<HTMLElement>('[data-unit]'));
      const target = pickUnit(
        units.map((el) => el.offsetTop),
        list.scrollTop,
        direction,
      );
      if (target === null) {
        jump(); // no later question: back to the newest line
        return;
      }
      stick.current = false;
      const key = units.find((el) => el.offsetTop === target)?.dataset.unit ?? null;
      pinScrolled.current = key;
      setPin(key === lastUnit.current ? key : null);
      list.scrollTop = target;
      setFaded(target > 2);
    };
    window.addEventListener(SUBTITLES_QUESTION_NAV, go);
    return () => window.removeEventListener(SUBTITLES_QUESTION_NAV, go);
  }, [jump, setPin]);

  // The available height changes when the window resizes or the control bar appears or hides
  // (locked view): re-measure, and let a drawer that filled the area keep filling it.
  const lastMax = useRef(0);
  useEffect(() => {
    const node = panelNode(sectionRef.current);
    const parent = node?.parentElement;
    if (!node || !parent || typeof ResizeObserver === 'undefined') return;
    const update = () => {
      const next = panelMax(sectionRef.current);
      const previous = lastMax.current || next;
      lastMax.current = next;
      if (next === previous) return;
      setHeight((current) => {
        const value = followPanelMax(current, previous, next, DEFAULT_HEIGHT);
        if (value !== current) saveHeight(value);
        return value;
      });
    };
    lastMax.current = panelMax(sectionRef.current);
    const observer = new ResizeObserver(update);
    observer.observe(parent);
    for (let el = node.nextElementSibling; el; el = el.nextElementSibling) observer.observe(el);
    return () => observer.disconnect();
  }, [subtitles.enabled]);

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
      say('Copied');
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
    const value = clamp(target, max);
    setHeight(value);
    saveHeight(value);
  };
  const resetHeight = () => {
    setHeight(DEFAULT_HEIGHT);
    saveHeight(DEFAULT_HEIGHT);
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
    if (drag.current) saveHeight(height);
    drag.current = null;
    setDragging(false);
  };
  const toggleFull = () => {
    const value = full ? DEFAULT_HEIGHT : maxHeight();
    setHeight(value);
    saveHeight(value);
  };
  const copyAnswer = (text: string): Promise<boolean> =>
    (onCopyAnswer?.(text) ?? Promise.resolve(false)).then((ok) => {
      if (ok) say('Copied');
      return ok;
    });
  const note = describeSubtitleStatus(subtitles.status);
  const subtitleProblem =
    subtitles.status.state === 'error'
      ? describeFailure({ kind: subtitles.status.kind ?? 'subtitle-stopped' })
      : null;
  const answerText = answerProblem ? answerProblemText(answerProblem) : null;
  const settingsFor = (
    problem: FailureText | null,
    tab: 'ai' | 'apis' | 'subtitles',
  ): { actionLabel: string; onAction(): void } | Record<string, never> =>
    problem?.action === 'settings' && onOpenSettings
      ? {
          actionLabel:
            tab === 'ai' || tab === 'apis' ? 'Open API settings' : 'Open subtitle settings',
          onAction: () => onOpenSettings(tab),
        }
      : {};

  return (
    <section
      ref={(el) => {
        sectionRef.current = el;
        // Set through the CSSOM (CSP-safe, no inline style attribute); the class below animates it.
        el?.style.setProperty('height', `${height}px`);
      }}
      aria-label="Subtitles"
      className={`glass relative flex max-h-full min-h-[6.5rem] shrink flex-col gap-1 overflow-hidden rounded-card px-3 py-2 ${dragging ? '' : 'transition-[height] duration-300 ease-out'} ${className}`}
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
        onDoubleClick={resetHeight}
        title="Drag to resize, double-click to reset"
        className="group absolute inset-x-8 top-0 z-10 grid h-3 touch-none place-items-center rounded-full focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span
          aria-hidden
          className="h-1.5 w-12 rounded-full bg-muted/60 group-hover:bg-muted group-focus-visible:bg-accent"
        />
      </div>
      <div className="flex shrink-0 items-center justify-between gap-2 pt-1">
        <p role="status" className="flex min-w-0 items-center gap-1.5 text-xs font-semibold">
          <span aria-hidden className="dot" />
          Subtitles on
          {subtitles.status.state === 'on' && subtitles.status.engine === 'cloud' && (
            <span
              role="img"
              aria-label="Cloud subtitles (AssemblyAI)"
              title="Cloud subtitles (AssemblyAI)"
              className="ml-1 text-warn [&_svg]:size-4"
            >
              <CloudIcon />
            </span>
          )}
          {note && <span className="truncate font-normal text-muted"> · {note}</span>}
          {announce && <span className="sr-only">. {announce}</span>}
        </p>
        <div className="flex shrink-0 items-center gap-1">
          {codePill}
          {/* What gets subtitles: people's voices (person icon) and shared screen sound. */}
          <SourceToggle
            label="People's voices"
            disabled={!peopleAllowed}
            on={subtitles.voices}
            onChange={subtitles.setVoices}
          >
            <PersonIcon />
          </SourceToggle>
          <SourceToggle
            label="Shared screen sound"
            disabled={!screenAllowed}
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
      {subtitleProblem && (
        <ProblemRow
          message={subtitleProblem.message}
          {...settingsFor(subtitleProblem, 'subtitles')}
        />
      )}
      {answerText && <ProblemRow message={answerText.message} {...settingsFor(answerText, 'ai')} />}
      {subtitles.status.state === 'on' && (
        <p className="flex h-4 shrink-0 items-center gap-1.5 truncate text-xs text-muted">
          {subtitles.listening.length > 0 ? (
            <>
              <span aria-hidden className="dot animate-pulse" />
              Listening… {subtitles.listening.map(nameOf).join(', ')}
            </>
          ) : (
            items.length === 0 && <>Waiting for speech</>
          )}
        </p>
      )}
      <ul
        ref={listRef}
        onScroll={onScroll}
        aria-label="Subtitle lines"
        tabIndex={0}
        className={`sub-scroll relative min-h-0 flex-1 snap-y snap-proximity overflow-x-hidden overflow-y-auto ${faded ? 'sub-fade' : ''} ${items.length === 0 ? 'hidden' : ''}`}
      >
        {segments.map((segment) => {
          const rows = segment.items.map((item) => {
            const index = indexOf.get(item.key) ?? 0;
            if (item.type === 'answer') {
              return (
                <li key={item.key} className="mt-2 first:mt-0">
                  <AnswerEntry
                    answer={item.answer}
                    onCancel={(id) => onCancelAnswer?.(id)}
                    onCopy={copyAnswer}
                    {...(onOpenSettings ? { onOpenSettings } : {})}
                  />
                </li>
              );
            }
            const line = item.line;
            const prev = items[index - 1];
            const same = prev?.type === 'line' && prev.line.sourceId === line.sourceId;
            const share = sourceKind(line.sourceId) === 'share';
            const tone = `sub-c${colorOf(line.sourceId)}`;
            const mark = subtitles.autoCopiedId === line.id;
            return (
              <li key={item.key} className={`flex gap-2 ${same ? '' : 'mt-2 first:mt-0'}`}>
                {/* A chat-style speaker badge on the first line of each run: mic or shared screen. */}
                <span
                  role={same ? undefined : 'img'}
                  aria-hidden={same ? true : undefined}
                  aria-label={same ? undefined : share ? 'Shared screen' : 'Microphone'}
                  title={share ? 'Shared screen' : 'Microphone'}
                  className={`${tone} mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-white/10 [&_svg]:size-4 ${same ? 'invisible' : ''}`}
                >
                  {share ? <ScreenIcon /> : <MicIcon />}
                </span>
                <div className="min-w-0 flex-1">
                  {!same && (
                    <p className={`${tone} text-xs leading-tight font-semibold`}>
                      {nameOf(line.sourceId)}
                    </p>
                  )}
                  {line.final ? (
                    <div className="flex items-start gap-1">
                      <button
                        type="button"
                        onClick={() => copyLine(line.id)}
                        title="Click to copy this line"
                        className="flex min-w-0 flex-1 items-start gap-2 rounded-field px-1 text-left text-lg leading-snug break-words text-fg transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
                      >
                        <span className="min-w-0 flex-1">{line.text}</span>
                        {copiedId === line.id ? (
                          <span className="pill-glass inline-flex shrink-0 items-center gap-1 px-2 text-xs text-fg [&_svg]:h-3 [&_svg]:w-3">
                            <CheckIcon />
                            Copied
                          </span>
                        ) : (
                          mark && (
                            <span className="shrink-0 pt-1 text-xs text-muted">
                              <span aria-hidden>• </span>Auto-copied
                            </span>
                          )
                        )}
                      </button>
                      {onAnswer && line.seq !== undefined && (
                        <button
                          type="button"
                          onClick={() => onAnswer(`${line.sourceId}:${line.seq}`)}
                          disabled={answerBusy}
                          aria-label="Answer this line"
                          title="Answer this line"
                          className="ctl-glass mt-1 !h-6 !w-6 shrink-0 text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 [&_svg]:size-3.5"
                        >
                          <SparkIcon />
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="px-1 text-lg leading-snug break-words text-fg opacity-70">
                      {line.text}
                    </p>
                  )}
                </div>
              </li>
            );
          });
          if (!segment.unit) return rows;
          // Trailing space (min-h-full) only after the LAST segment, never between units.
          const pinned = pinnedKey === segment.key && segment === segments[segments.length - 1];
          return (
            <li
              key={segment.key}
              data-unit={segment.key}
              className={`snap-start border-t border-white/10 pt-2 mt-2 first:mt-0 first:border-t-0 first:pt-0 ${pinned ? 'min-h-full' : ''}`}
            >
              <ul aria-label="Question and answer" className="grid">
                {rows}
              </ul>
            </li>
          );
        })}
      </ul>
      {!atBottom && items.length > 0 && (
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
