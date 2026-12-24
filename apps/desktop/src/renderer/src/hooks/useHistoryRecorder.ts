import { useEffect, useRef } from 'react';
import { HISTORY_LIMITS, type HistoryApi, type HistoryEntry } from '@hostbridge/shared';
import type { SubtitleLine } from '../subtitles/types';
import { sourceKind } from '../subtitles/types';
import type { AnswerCard } from './useAnswers';

/** Entries that trigger a send, and how long the first waiting entry may wait. */
export const HISTORY_BATCH_SIZE = 20;
export const HISTORY_FLUSH_MS = 10_000;

const cut = (text: string) => text.slice(0, HISTORY_LIMITS.maxTextLength);

/**
 * Saves finished subtitle lines and completed answers of a room the user owns, when the user turned
 * history on. Entries wait in memory and are sent in batches: at 20 entries, 10 seconds after the
 * first waiting one, and when recording stops (subtitles off, call end). The timer runs only while
 * something waits. Not saved: partial lines, cancelled or failed answers, and the owner's own voice
 * unless `saveOwnVoice` (Subtitles for my voice is on, so those lines are shown and saved alike).
 * A dismissed answer stays saved.
 */
export function useHistoryRecorder({
  api,
  record,
  code,
  lines,
  answers,
  nameOf,
  isOwnVoice,
  saveOwnVoice = false,
}: {
  api: Pick<HistoryApi, 'append'> | null;
  /** True only for an owned room, with saving on, subtitles on and in the call. */
  record: boolean;
  code: string | null;
  lines: readonly SubtitleLine[];
  answers: readonly AnswerCard[];
  nameOf(sourceId: string): string;
  isOwnVoice(sourceId: string): boolean;
  /** Save your own voice lines too (Subtitles for my voice is on). */
  saveOwnVoice?: boolean;
}): void {
  const active = record && api !== null && code !== null;
  const buffer = useRef<HistoryEntry[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seen = useRef(new Set<string>());
  const apiRef = useRef(api);
  apiRef.current = api;
  const send = useRef<((entries: HistoryEntry[]) => void) | null>(null);
  const nameRef = useRef(nameOf);
  nameRef.current = nameOf;
  const ownRef = useRef(isOwnVoice);
  ownRef.current = isOwnVoice;
  const saveOwnRef = useRef(saveOwnVoice);
  saveOwnRef.current = saveOwnVoice;

  useEffect(() => {
    const target = apiRef.current;
    if (!active || !target || !code) return;
    const session = (globalThis.crypto?.randomUUID?.() ?? String(Date.now())).slice(0, 64);
    const flush = () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      const entries = buffer.current;
      buffer.current = [];
      for (let i = 0; i < entries.length; i += HISTORY_LIMITS.maxAppendEntries) {
        target
          .append({ code, session, entries: entries.slice(i, i + HISTORY_LIMITS.maxAppendEntries) })
          .catch(() => undefined);
      }
    };
    send.current = (entries) => {
      buffer.current.push(...entries);
      if (buffer.current.length >= HISTORY_BATCH_SIZE) flush();
      else if (timer.current === undefined && buffer.current.length > 0) {
        timer.current = setTimeout(flush, HISTORY_FLUSH_MS);
      }
    };
    return () => {
      send.current = null;
      flush();
      seen.current.clear();
    };
  }, [active, code]);

  useEffect(() => {
    if (!active) return;
    const fresh: HistoryEntry[] = [];
    for (const line of lines) {
      const key = `l${line.id}`;
      if (!line.final || line.text.trim() === '' || seen.current.has(key)) continue;
      seen.current.add(key);
      if (!saveOwnRef.current && ownRef.current(line.sourceId)) continue;
      fresh.push({
        t: Date.now(),
        kind: 'line',
        who: nameRef.current(line.sourceId).slice(0, 100),
        src: sourceKind(line.sourceId) === 'share' ? 'share' : 'mic',
        text: cut(line.text),
      });
    }
    for (const card of answers) {
      const key = `a${card.id}`;
      if (card.state !== 'done' || card.text.trim() === '' || seen.current.has(key)) continue;
      seen.current.add(key);
      fresh.push({
        t: Date.now(),
        kind: 'answer',
        who: 'Answer',
        src: 'mic',
        text: cut(card.text),
        ...(card.question ? { q: cut(card.question) } : {}),
        ...(card.afterLineId !== null ? { qid: card.afterLineId } : {}),
        ...(card.model ? { model: card.model.slice(0, 100) } : {}),
      });
    }
    if (fresh.length > 0) send.current?.(fresh);
  }, [active, lines, answers]);
}
