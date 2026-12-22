import { describe, expect, it, vi } from 'vitest';
import {
  createQuestionTracker,
  isQuestion,
  INCOMPLETE_EXTRA_MS,
  SETTLE_MS,
  type Candidate,
  type Schedule,
} from './trigger';

describe('isQuestion', () => {
  it.each([
    'What is your experience with React?',
    'so what did you build at your last job',
    'Okay, so how does closure work',
    'Tell me about yourself',
    'walk me through your resume',
    'you built it with Node?',
    'Can you explain closures',
    'Do you know TypeScript',
    'aap kya project karte ho',
    'ye kaise kaam karta hai',
    'tum kyun chhod rahe ho',
    'तुम्हारा नाम क्या है',
  ])('answers %s', (text) => {
    expect(isQuestion(text)).toBe(true);
  });

  it.each([
    'I worked at Acme for three years.',
    'Thanks for joining today',
    "Let's get started",
    'That is great',
    'ok',
    '',
    '   ',
  ])('skips %j', (text) => {
    expect(isQuestion(text)).toBe(false);
  });
});

/** A hand-driven clock: nothing runs until `advance`. */
function manualTimers() {
  let clock = 0;
  let next = 0;
  const jobs = new Map<number, { at: number; fn: () => void }>();
  const schedule: Schedule = (ms, fn) => {
    const id = ++next;
    jobs.set(id, { at: clock + ms, fn });
    return () => jobs.delete(id);
  };
  const advance = (ms: number): void => {
    clock += ms;
    for (const [id, job] of [...jobs]) {
      if (job.at <= clock && jobs.delete(id)) job.fn();
    }
  };
  return { schedule, advance, count: () => jobs.size };
}

function setup(accept: (t: string) => boolean = () => true) {
  const timers = manualTimers();
  const seen: Candidate[] = [];
  const tracker = createQuestionTracker({
    onCandidate: (c) => seen.push(c),
    accept,
    schedule: timers.schedule,
  });
  return { timers, seen, tracker };
}

describe('question tracker', () => {
  it('merges lines from one source that arrive within the settle time', () => {
    const { timers, seen, tracker } = setup();
    tracker.push('remote', 'So tell me.');
    timers.advance(400);
    tracker.push('remote', 'about your last project.');
    timers.advance(SETTLE_MS - 1);
    expect(seen).toEqual([]); // the second line restarted the wait
    timers.advance(1);
    expect(seen).toEqual([{ source: 'remote', text: 'So tell me. about your last project.' }]);
  });

  it('keeps sources apart', () => {
    const { timers, seen, tracker } = setup();
    tracker.push('remote', 'What is a closure?');
    tracker.push('share', 'Welcome to the demo.');
    timers.advance(SETTLE_MS);
    expect(seen.map((c) => c.source).sort()).toEqual(['remote', 'share']);
  });

  it('drops a merged text that fails the mode check', () => {
    const { timers, seen, tracker } = setup(isQuestion);
    tracker.push('remote', 'I think we are good.');
    timers.advance(SETTLE_MS);
    expect(seen).toEqual([]);
  });

  it('holds no timer when idle or after reset', () => {
    const { timers, seen, tracker } = setup();
    expect(timers.count()).toBe(0);
    tracker.push('remote', 'What is this?');
    expect(timers.count()).toBe(1);
    tracker.reset();
    expect(timers.count()).toBe(0);
    timers.advance(SETTLE_MS);
    expect(seen).toEqual([]);
    tracker.push('remote', 'What is that?');
    timers.advance(SETTLE_MS);
    expect(timers.count()).toBe(0);
  });

  it('uses real timers by default and waits the normal pause', () => {
    vi.useFakeTimers();
    try {
      const seen: Candidate[] = [];
      const tracker = createQuestionTracker({
        onCandidate: (c) => seen.push(c),
        accept: () => true,
      });
      tracker.push('remote', 'Why?');
      vi.advanceTimersByTime(SETTLE_MS - 1);
      expect(seen).toHaveLength(0);
      vi.advanceTimersByTime(1);
      expect(seen).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits longer when the last words stop mid-sentence, so a thinking pause keeps one question', () => {
    const { timers, seen, tracker } = setup();
    tracker.push('remote', 'Can you explain the difference between');
    timers.advance(SETTLE_MS);
    expect(seen).toEqual([]); // no full stop: still waiting
    timers.advance(INCOMPLETE_EXTRA_MS);
    expect(seen).toHaveLength(1);
  });

  it('reads the wait again for every line, so a changed setting applies at once', () => {
    const timers = manualTimers();
    const seen: Candidate[] = [];
    let wait = 1000;
    const tracker = createQuestionTracker({
      onCandidate: (c) => seen.push(c),
      accept: () => true,
      schedule: timers.schedule,
      settleMs: () => wait,
    });
    tracker.push('remote', 'What is DNS?');
    timers.advance(1000);
    expect(seen).toHaveLength(1);
    wait = 4000;
    tracker.push('remote', 'What is TCP?');
    timers.advance(3999);
    expect(seen).toHaveLength(1);
    timers.advance(1);
    expect(seen).toHaveLength(2);
  });
});
