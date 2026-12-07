import { z } from 'zod';

/**
 * Plain-English text for every failure of the answer service and the subtitle engine. One pure
 * function, so the page never shows a status code, raw server text, a stack or a key.
 */

export const FAILURE_KINDS = [
  // answers
  'key-invalid',
  'rate-limited',
  'quota',
  'all-keys-out',
  'no-keys',
  'offline',
  'timeout',
  'server',
  'stalled',
  'empty',
  'aborted',
  'unknown',
  // subtitles
  'subtitle-key-invalid',
  'subtitle-quota',
  'subtitle-rate',
  'subtitle-network',
  'subtitle-model',
  'subtitle-stopped',
  'mic-missing',
] as const;
export const failureKindSchema = z.enum(FAILURE_KINDS);
export type FailureKind = z.infer<typeof failureKindSchema>;

export interface FailureInfo {
  kind: FailureKind;
  /** 'gemini' or 'groq'; other text is ignored. */
  provider?: string;
  /** For `all-keys-out`: minutes until the first key can be used again. */
  retryMinutes?: number;
}

export interface FailureText {
  message: string;
  /** `settings`: the page may offer a button that opens the API or subtitle settings. */
  action: 'settings' | 'none';
}

const PROVIDER_NAMES: Record<string, string> = { gemini: 'Gemini', groq: 'Groq' };
const API_SETTINGS = 'Settings > APIs & keys';
const SUBTITLE_SETTINGS = 'Settings > Subtitles';

/** The message for a failure, or null when nothing should be shown (the user cancelled). */
export function describeFailure(info: FailureInfo): FailureText | null {
  const name = (info.provider && PROVIDER_NAMES[info.provider]) || 'The answer service';
  const text = (message: string, action: FailureText['action'] = 'none'): FailureText => ({
    message,
    action,
  });
  switch (info.kind) {
    case 'aborted':
      return null;
    case 'key-invalid':
      return text(`Your ${name} key was rejected. Check it in ${API_SETTINGS}.`, 'settings');
    case 'quota':
      return text(
        `${name}'s free limit is used up for this key. Add another key in ${API_SETTINGS}.`,
        'settings',
      );
    case 'rate-limited':
      return text(`${name} is busy right now (too many requests). Try again in a minute.`);
    case 'all-keys-out': {
      const when =
        info.retryMinutes !== undefined
          ? `Try again in about ${String(Math.max(1, Math.round(info.retryMinutes)))} min, or add`
          : 'Add';
      return text(
        `All answer keys are out of quota. ${when} another key in ${API_SETTINGS}.`,
        'settings',
      );
    }
    case 'no-keys':
      return text(
        `No answer key is ready. Add or turn on a key in ${API_SETTINGS}, then ask again.`,
        'settings',
      );
    case 'offline':
      return text(`Could not reach ${name}. Check your internet connection.`);
    case 'timeout':
      return text(`${name} took too long to reply. Try again.`);
    case 'server':
      return text(`${name} is having trouble right now. Try again in a moment.`);
    case 'stalled':
      return text('The answer stopped part way. Use "Answer this line" to ask again.');
    case 'empty':
      return text(`${name} sent no answer. Try again.`);
    case 'subtitle-key-invalid':
      return text(
        `Your AssemblyAI key was rejected. Check it in ${SUBTITLE_SETTINGS}.`,
        'settings',
      );
    case 'subtitle-quota':
      return text(
        `Your AssemblyAI credit is used up. Add another key in ${SUBTITLE_SETTINGS} or use the local model.`,
        'settings',
      );
    case 'subtitle-rate':
      return text(
        'AssemblyAI is limiting new sessions. Subtitles will try again in about a minute.',
      );
    case 'subtitle-network':
      return text(
        'Could not reach the subtitle service or download the speech model. Check your internet connection and try again.',
      );
    case 'subtitle-model':
      return text(
        `The speech model is missing or damaged. Download it again in ${SUBTITLE_SETTINGS}.`,
        'settings',
      );
    case 'subtitle-stopped':
      return text('The subtitle engine stopped. Turn subtitles off and on to try again.');
    case 'mic-missing':
      return text(
        'No microphone or audio source was found. Check that it is connected and allowed, then turn subtitles on again.',
      );
    case 'unknown':
      return text('Something went wrong answering that. Try again.');
  }
}
