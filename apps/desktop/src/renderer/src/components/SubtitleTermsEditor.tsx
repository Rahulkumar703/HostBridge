import { useEffect, useId, useState } from 'react';
import {
  SUBTITLE_MAX_USER_TERMS,
  SUBTITLE_MAX_USER_TERM_LENGTH,
  type SubtitlesApi,
} from '@hostbridge/shared';

/** One term per line: trimmed, empties dropped, duplicates removed (first spelling wins). */
export function parseTerms(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const term = raw.trim();
    if (term === '' || seen.has(term.toLowerCase())) continue;
    seen.add(term.toLowerCase());
    out.push(term);
  }
  return out;
}

/** Settings > Subtitles: the user's own words, saved on this PC only. */
export function SubtitleTermsEditor({ api }: { api: Pick<SubtitlesApi, 'getTerms' | 'setTerms'> }) {
  const id = useId();
  const [text, setText] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saved' | 'failed'>('idle');

  useEffect(() => {
    let current = true;
    api
      .getTerms()
      .then((terms) => current && setText(terms.join('\n')))
      .catch(() => undefined)
      .finally(() => current && setLoaded(true));
    return () => {
      current = false;
    };
  }, [api]);

  const terms = parseTerms(text);
  const tooLong = terms.filter((t) => t.length > SUBTITLE_MAX_USER_TERM_LENGTH);
  const tooMany = terms.length > SUBTITLE_MAX_USER_TERMS;
  const error = tooMany
    ? `Too many words. Keep at most ${SUBTITLE_MAX_USER_TERMS}.`
    : tooLong.length > 0
      ? `Each word or name can have at most ${SUBTITLE_MAX_USER_TERM_LENGTH} characters. Shorten "${tooLong[0]?.slice(0, 20)}…".`
      : null;

  const save = async () => {
    if (error) return;
    try {
      await api.setTerms(terms);
      setText(terms.join('\n'));
      setStatus('saved');
    } catch {
      setStatus('failed');
    }
  };

  return (
    <section aria-labelledby={`${id}-h`} className="grid gap-2">
      <h3 id={`${id}-h`} className="text-sm font-medium">
        Technical words
      </h3>
      <label htmlFor={`${id}-t`} className="text-xs text-muted">
        Words and names subtitles should spell right, for example Kubernetes, useEffect. Stays on
        this PC. One per line.
      </label>
      <textarea
        id={`${id}-t`}
        value={text}
        disabled={!loaded}
        rows={4}
        spellCheck={false}
        aria-invalid={error !== null}
        aria-describedby={`${id}-n`}
        onChange={(e) => {
          setText(e.target.value);
          setStatus('idle');
        }}
        className="field resize-y font-mono text-sm"
      />
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={!loaded || error !== null}
          className="btn btn-secondary"
        >
          Save words
        </button>
        <span id={`${id}-n`} className="text-xs text-muted tabular-nums">
          {terms.length} of {SUBTITLE_MAX_USER_TERMS} words
        </span>
        {status === 'saved' && !error && <span aria-live="polite">Saved</span>}
      </div>
      {(error || status === 'failed') && (
        <p role="alert" className="text-xs text-warn">
          {error ?? 'Could not save your words. Try again.'}
        </p>
      )}
    </section>
  );
}
