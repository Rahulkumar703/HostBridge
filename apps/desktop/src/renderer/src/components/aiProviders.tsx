import type { ReactNode } from 'react';
import { ANSWER_PROVIDER_IDS, type AnswerProviderId } from '@hostbridge/shared';
import { GeminiMark, GroqMark } from './Icons';

/** What the AI settings show about each provider. Add a provider here (and in shared) to extend. */
export const AI_PROVIDERS: Record<
  AnswerProviderId,
  { name: string; model: string; tip: string; icon: ReactNode }
> = {
  gemini: {
    name: 'Gemini',
    model: 'Gemini 3.5 Flash-Lite',
    tip: 'Keys from the same Google project share one limit. Google gives no usage numbers for a key, so the counts here are only what this app sent; exact usage is in Google AI Studio.',
    icon: <GeminiMark />,
  },
  groq: {
    name: 'Groq',
    model: 'openai/gpt-oss-20b',
    tip: 'Keys from the same Groq organization share one limit. The requests left are exact, read from Groq after each answer.',
    icon: <GroqMark />,
  },
};

/** Display order of the providers in pickers (Groq first, as the built-in default). */
export const AI_PROVIDER_LIST: readonly AnswerProviderId[] = [...ANSWER_PROVIDER_IDS].sort(
  (a, b) => (a === 'groq' ? -1 : b === 'groq' ? 1 : 0),
);
