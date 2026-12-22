import type { TimelineItem } from './timeline';

/** Fired on `window` to move the subtitle list to the previous or next question. */
export const SUBTITLES_QUESTION_NAV = 'hostbridge:subtitles-question-nav';

export type QuestionDirection = 'previous' | 'next';

/**
 * Moves the subtitle list to the previous or next question (a question line and the answer that
 * follows it). Call it from the question keys; it does nothing while the list is not shown.
 */
export function navigateQuestion(direction: QuestionDirection): void {
  window.dispatchEvent(
    new CustomEvent<QuestionDirection>(SUBTITLES_QUESTION_NAV, { detail: direction }),
  );
}

/** A run of timeline items. A `unit` starts at a question line and holds its answers. */
export interface Segment<L, A> {
  key: string;
  unit: boolean;
  items: TimelineItem<L, A>[];
}

/**
 * Groups the timeline: a line that has answers right after it becomes one unit with them; an
 * answer with no line before it is a unit alone; every other line is a plain segment of one.
 */
export function groupUnits<L, A>(items: readonly TimelineItem<L, A>[]): Segment<L, A>[] {
  const out: Segment<L, A>[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    const last = out[out.length - 1];
    if (item.type === 'answer') {
      if (last && last.items[0]?.type === 'line') {
        last.unit = true;
        last.items.push(item);
      } else if (last && last.unit) {
        last.items.push(item);
      } else {
        out.push({ key: item.key, unit: true, items: [item] });
      }
    } else {
      out.push({ key: item.key, unit: false, items: [item] });
    }
  }
  return out;
}

/**
 * The unit to scroll to. `tops` are the unit start offsets (ascending). "Previous" goes to the
 * start of the unit being read when the view is inside it, else to the one before; "next" goes to
 * the following unit, or null when there is none (the caller then shows the newest line).
 */
export function pickUnit(
  tops: readonly number[],
  scrollTop: number,
  direction: QuestionDirection,
): number | null {
  const SLACK = 8;
  let current = -1;
  for (let i = 0; i < tops.length; i++) {
    if ((tops[i] ?? 0) <= scrollTop + SLACK) current = i;
  }
  if (direction === 'next') return tops[current + 1] ?? null;
  if (current < 0) return tops[0] ?? null;
  const here = tops[current] ?? 0;
  if (scrollTop - here > SLACK) return here;
  return tops[current - 1] ?? here;
}

export interface ScrollPlanInput {
  /** Key of the newest question unit, or null when there is none. */
  newestUnit: string | null;
  /** The newest unit key seen on the previous run. */
  previousNewest: string | null;
  /** The unit currently pinned (question at the top), if any. */
  pinned: string | null;
  /** The unit whose top we already scrolled to. */
  pinScrolled: string | null;
  /** The reader is following the newest content. */
  stick: boolean;
  /** The user preference "always follow the newest". */
  scrollToLatest: boolean;
  /** The pinned unit is rendered in the list. */
  pinnedInList: boolean;
}

export interface ScrollPlan {
  pin: string | null;
  scroll: 'unit' | 'bottom' | 'none';
}

/**
 * Decides what the subtitle list does after its content changed. A new question unit is pinned
 * when the reader is following; a pinned unit is scrolled to its question line ONCE and never
 * followed to the bottom while its answer grows. Only plain lines (no pinned unit) follow the end.
 */
export function planScroll(input: ScrollPlanInput): ScrollPlan {
  const following = input.stick || input.scrollToLatest;
  let pin = input.pinned;
  if (input.newestUnit && input.newestUnit !== input.previousNewest && following) {
    pin = input.newestUnit;
  }
  if (pin && input.pinnedInList) {
    return { pin, scroll: input.pinScrolled === pin ? 'none' : 'unit' };
  }
  return { pin, scroll: following ? 'bottom' : 'none' };
}
