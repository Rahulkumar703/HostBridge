import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { AnswerEvent, AnswerProviderId, AnswersApi, FailureKind } from '@hostbridge/shared';

/** Fired on `window` by the settings page after it saved answer settings, so the call re-reads them. */
export const ANSWER_SETTINGS_CHANGED = 'hostbridge:answer-settings-changed';

export type AnswerState = 'answering' | 'done' | 'failed';

export interface AnswerCard {
  id: string;
  /** The newest subtitle line when the answer started (null: none yet). */
  afterLineId: number | null;
  question: string;
  provider: AnswerProviderId;
  model: string;
  /** The key's name, never its value. */
  keyLabel: string;
  text: string;
  state: AnswerState;
  message?: string;
  /** Why it failed; the card words it itself (never the raw message). */
  kind?: FailureKind;
  failedProvider?: AnswerProviderId;
  retryMinutes?: number;
}

export interface AnswerStatus {
  state: 'off' | 'idle' | 'answering' | 'unavailable';
  message?: string;
  kind?: FailureKind;
  provider?: AnswerProviderId;
  retryMinutes?: number;
}

/** Answers kept in memory (oldest dropped first). */
export const MAX_ANSWERS = 20;

interface Model {
  answers: AnswerCard[];
  status: AnswerStatus | null;
}
const EMPTY: Model = { answers: [], status: null };

type Action =
  | { type: 'event'; event: AnswerEvent; afterLineId: number | null }
  | { type: 'dismiss'; id: string }
  | { type: 'clear' };

function patch(model: Model, id: string, change: (card: AnswerCard) => AnswerCard): Model {
  let hit = false;
  const answers = model.answers.map((card) => {
    if (card.id !== id) return card;
    hit = true;
    return change(card);
  });
  return hit ? { ...model, answers } : model;
}

export function reduceAnswers(model: Model, action: Action): Model {
  if (action.type === 'clear') return EMPTY;
  if (action.type === 'dismiss') {
    return { ...model, answers: model.answers.filter((card) => card.id !== action.id) };
  }
  const event = action.event;
  switch (event.type) {
    case 'started': {
      if (model.answers.some((card) => card.id === event.id)) return model;
      const card: AnswerCard = {
        id: event.id,
        afterLineId: action.afterLineId,
        question: event.question,
        provider: event.provider,
        model: event.model,
        keyLabel: event.keyLabel,
        text: '',
        state: 'answering',
      };
      return { ...model, answers: [...model.answers, card].slice(-MAX_ANSWERS) };
    }
    case 'delta':
      return patch(model, event.id, (card) =>
        card.state === 'answering' ? { ...card, text: card.text + event.text } : card,
      );
    case 'done':
      return patch(model, event.id, (card) =>
        card.state === 'answering' ? { ...card, state: 'done' } : card,
      );
    case 'failed': {
      // Cancelled or replaced before any words: nothing to show, so the card just goes away.
      if (event.kind === 'aborted') {
        const card = model.answers.find((c) => c.id === event.id);
        if (card && card.text === '') {
          return { ...model, answers: model.answers.filter((c) => c.id !== event.id) };
        }
      }
      return patch(model, event.id, (card) => ({
        ...card,
        state: 'failed',
        message: event.message,
        ...(event.kind ? { kind: event.kind } : {}),
        ...(event.provider ? { failedProvider: event.provider } : {}),
        ...(event.retryMinutes !== undefined ? { retryMinutes: event.retryMinutes } : {}),
      }));
    }
    case 'status':
      return {
        ...model,
        status: {
          state: event.state,
          message: event.message,
          ...(event.kind ? { kind: event.kind } : {}),
          ...(event.provider ? { provider: event.provider } : {}),
          ...(event.retryMinutes !== undefined ? { retryMinutes: event.retryMinutes } : {}),
        },
      };
  }
}

export interface AnswersState {
  /** Answering is switched on in the settings (read only while subtitles are on). */
  enabled: boolean;
  /** Up to 20 answers, oldest first. */
  answers: readonly AnswerCard[];
  status: AnswerStatus | null;
  /** True while an answer is streaming. */
  busy: boolean;
  answerThis(lineId: string): void;
  /** Stops a streaming answer and removes it. */
  cancel(id: string): void;
  /** Removes an answer from the list. */
  dismiss(id: string): void;
}

/** The default bridge from the preload API, if present. */
export function bridgeAnswers(): AnswersApi | null {
  const bridge = (window as { hostbridge?: { answers?: AnswersApi } }).hostbridge;
  return bridge?.answers ?? null;
}

/**
 * The answers of the call. It reads the settings and listens to answer events only while
 * subtitles are on; the settings are read again when the settings page says they changed (no
 * polling). Everything is dropped when subtitles go off or the call ends.
 */
export function useAnswers({
  api,
  subtitlesOn,
  inCall,
  newestLineId,
  autoCopy = false,
  copyText,
}: {
  api: AnswersApi | null;
  subtitlesOn: boolean;
  inCall: boolean;
  /** The newest subtitle line right now; an answer is placed after it. Read when it starts. */
  newestLineId?(): number | null;
  /** Copy each answer when it finishes. */
  autoCopy?: boolean;
  copyText?(text: string): Promise<void>;
}): AnswersState {
  const [enabled, setEnabled] = useState(false);
  const [model, dispatch] = useReducer(reduceAnswers, EMPTY);
  const [startFailed, setStartFailed] = useState(false);
  const active = api !== null && subtitlesOn && inCall;
  const newestRef = useRef(newestLineId);
  newestRef.current = newestLineId;
  const copyRef = useRef(copyText);
  copyRef.current = copyText;
  const copied = useRef(new Set<string>());

  useEffect(() => {
    if (!api || !active) return;
    let current = true;
    const read = () => {
      api
        .getSettings()
        .then((settings) => current && setEnabled(settings.enabled))
        .catch(() => current && setEnabled(false));
    };
    read();
    window.addEventListener(ANSWER_SETTINGS_CHANGED, read);
    return () => {
      current = false;
      window.removeEventListener(ANSWER_SETTINGS_CHANGED, read);
      setEnabled(false);
    };
  }, [api, active]);

  const listening = active && enabled;
  useEffect(() => {
    if (!api || !listening) return;
    const off = api.onEvent((event) =>
      dispatch({ type: 'event', event, afterLineId: newestRef.current?.() ?? null }),
    );
    return () => {
      off();
      dispatch({ type: 'clear' });
      setStartFailed(false);
      copied.current.clear();
    };
  }, [api, listening]);

  // Each finished answer is copied once, only when the user turned that on.
  useEffect(() => {
    if (!autoCopy) return;
    for (const card of model.answers) {
      if (card.state !== 'done' || card.text === '' || copied.current.has(card.id)) continue;
      copied.current.add(card.id);
      copyRef.current?.(card.text).catch(() => undefined);
    }
  }, [model.answers, autoCopy]);

  const answerThis = useCallback(
    (lineId: string) => {
      if (!api) return;
      setStartFailed(false);
      api.answerThis(lineId).catch(() => setStartFailed(true));
    },
    [api],
  );
  const cancel = useCallback(
    (id: string) => {
      // The entry goes at once; a late event for it is ignored.
      dispatch({ type: 'dismiss', id });
      api?.cancel().catch(() => undefined);
    },
    [api],
  );
  const dismiss = useCallback((id: string) => dispatch({ type: 'dismiss', id }), []);

  const status: AnswerStatus | null = startFailed
    ? {
        state: 'unavailable',
        message:
          'Could not answer that line. Lines from before answers were turned on cannot be answered.',
      }
    : model.status; // a global problem clears when the next answer starts or succeeds (status idle)
  const busy = model.answers.some((card) => card.state === 'answering');
  return useMemo(
    () => ({
      enabled: listening,
      answers: model.answers,
      status,
      busy,
      answerThis,
      cancel,
      dismiss,
    }),
    // `status` is derived from the two values below.
    [listening, model.answers, model.status, startFailed, busy, answerThis, cancel, dismiss],
  );
}
