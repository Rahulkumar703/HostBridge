import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { languageLabel, resolveLanguage } from './languages';
import type { Token, TokenStream } from './prism';
import type * as PrismLoader from './prism';
import type * as PrismNs from 'prismjs';

type Prism = typeof PrismNs;
type CopyState = 'idle' | 'done' | 'failed';

/** Above this size the block stays plain: highlighting a huge block would stall the UI. */
const HIGHLIGHT_MAX = 20000;

function classOf(token: Token): string {
  const alias = Array.isArray(token.alias) ? token.alias : token.alias ? [token.alias] : [];
  return [token.type, ...alias]
    .filter((t) => /^[\w-]+$/.test(t))
    .map((t) => `tok-${t}`)
    .join(' ');
}

function renderStream(stream: TokenStream, prefix = ''): ReactNode[] {
  const list = Array.isArray(stream) ? stream : [stream];
  return list.map((item, i) => {
    if (typeof item === 'string') return item;
    return (
      <span key={`${prefix}${i}`} className={classOf(item)}>
        {renderStream(item.content, `${prefix}${i}.`)}
      </span>
    );
  });
}

let prismModule: Promise<typeof PrismLoader> | null = null;
const loadModule = () => (prismModule ??= import('./prism'));

/** Fenced code in the editor style: language chip, Copy, highlighted text (after a lazy load). */
export const CodeBlock = memo(function CodeBlock({ code, lang }: { code: string; lang: string }) {
  const id = resolveLanguage(lang);
  const [prism, setPrism] = useState<Prism | null>(null);
  const [copy, setCopy] = useState<CopyState>('idle');
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!id || code.length > HIGHLIGHT_MAX) return;
    let live = true;
    loadModule()
      .then((m) => m.loadPrism())
      .then((p) => live && setPrism(p))
      .catch(() => undefined); // the plain block stays
    return () => {
      live = false;
    };
  }, [id, code.length > HIGHLIGHT_MAX]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const body = useMemo<ReactNode>(() => {
    if (!prism || !id || code.length > HIGHLIGHT_MAX) return code;
    const grammar = prism.languages[id];
    if (!grammar) return code;
    try {
      return renderStream(prism.tokenize(code, grammar));
    } catch {
      return code;
    }
  }, [prism, id, code]);

  const onCopy = () => {
    window.clearTimeout(timer.current);
    window.hostbridge.copySubtitleText(code).then(
      () => setCopy('done'),
      () => setCopy('failed'),
    );
    timer.current = window.setTimeout(() => setCopy('idle'), 2000);
  };

  return (
    <div className="md-codeblock">
      <div className="md-code-head">
        <span className="md-code-lang">{languageLabel(lang)}</span>
        <button type="button" className="md-code-copy" onClick={onCopy}>
          {copy === 'done' ? 'Copied' : copy === 'failed' ? 'Too long to copy' : 'Copy'}
        </button>
      </div>
      <pre
        className="sub-scroll md-pre"
        data-lang={lang || undefined}
        tabIndex={0}
        aria-label={`${languageLabel(lang)} code`}
      >
        <code>{body}</code>
      </pre>
    </div>
  );
});
