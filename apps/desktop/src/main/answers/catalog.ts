import type { AnswerProviderId } from '@hostbridge/shared';

/**
 * Model ids and endpoints in one place (spec section 7: ids change quickly). Override any field
 * with `resolveCatalog`, for example from a setting or a test.
 */
export interface ProviderCatalogEntry {
  model: string;
  baseUrl: string;
  /** OpenAI-style only: Groq gpt-oss accepts low, medium or high. */
  reasoningEffort?: string;
  /** OpenAI-style only: extra completion tokens for hidden reasoning, added to the answer limit. */
  reasoningTokenAllowance?: number;
}

export type AnswerCatalog = Record<AnswerProviderId, ProviderCatalogEntry>;

export const DEFAULT_ANSWER_CATALOG: AnswerCatalog = {
  gemini: {
    model: 'gemini-3.5-flash-lite',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
  groq: {
    model: 'openai/gpt-oss-20b',
    baseUrl: 'https://api.groq.com/openai/v1',
    reasoningEffort: 'low',
    reasoningTokenAllowance: 300,
  },
};

export function resolveCatalog(
  overrides: Partial<Record<AnswerProviderId, Partial<ProviderCatalogEntry>>> = {},
): AnswerCatalog {
  return {
    gemini: { ...DEFAULT_ANSWER_CATALOG.gemini, ...overrides.gemini },
    groq: { ...DEFAULT_ANSWER_CATALOG.groq, ...overrides.groq },
  };
}
