/** What a failed AssemblyAI streaming connection means for the key that was used (ADR-0018). */
export type CloudFailure =
  /** The account has no credit left: skip this key until the user rechecks. */
  | 'exhausted'
  /** Missing, wrong or disabled key, or billing not set up: skip this key. */
  | 'invalid'
  /** Too many new sessions this minute: the key is fine, wait about a minute. */
  | 'rate'
  /** The temporary token was too old: ask for a new one with the same key. */
  | 'token'
  /** Network or server trouble: no verdict on the key, try again later. */
  | 'other';

/**
 * Close code 1008 covers both the rate limit and credential problems, so the text of the server's
 * `Error` message decides (docs: streaming "common session errors and closures"). Unknown 1008
 * text counts as an unusable key so a broken key can never cause a reconnect loop.
 */
export function classifyCloudError(text: string, closeCode?: number): CloudFailure {
  const t = text.toLowerCase();
  if (t.includes('insufficient funds')) return 'exhausted';
  if (t.includes('too many concurrent sessions')) return 'rate';
  if (t.includes('signature has expired')) return 'token';
  if (
    t.includes('invalid api key') ||
    t.includes('api key is disabled') ||
    t.includes('missing authorization') ||
    t.includes('no metronome account')
  ) {
    return 'invalid';
  }
  if (closeCode === 1008) return 'invalid';
  return 'other';
}

/** The HTTP status of the token request, as a verdict on the key. */
export function classifyTokenStatus(status: number, body = ''): CloudFailure {
  const verdict = classifyCloudError(body);
  if (verdict !== 'other') return verdict;
  if (status === 402) return 'exhausted';
  if (status === 401 || status === 403) return 'invalid';
  if (status === 429) return 'rate';
  return 'other';
}
