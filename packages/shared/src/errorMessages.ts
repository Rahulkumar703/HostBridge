import { z } from 'zod';

/**
 * Plain-English text for every failure of the subtitle engine. One pure function, so the page never
 * shows a status code, raw server text, a stack or a key.
 */

export const FAILURE_KINDS = [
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
}

export interface FailureText {
  message: string;
  /** `settings`: the page may offer a button that opens the subtitle settings. */
  action: 'settings' | 'none';
}

const SUBTITLE_SETTINGS = 'Settings > Subtitles';

/** The message for a failure. */
export function describeFailure(info: FailureInfo): FailureText {
  const text = (message: string, action: FailureText['action'] = 'none'): FailureText => ({
    message,
    action,
  });
  switch (info.kind) {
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
  }
}
