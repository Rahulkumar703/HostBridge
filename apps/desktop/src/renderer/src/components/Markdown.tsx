import { memo, type ReactNode } from 'react';
import { CodeBlock } from './code/CodeBlock';

/**
 * A tiny Markdown renderer for AI answers. It builds React elements directly (never an HTML
 * string), so there is no raw HTML and nothing to sanitize: text is always escaped by React.
 * Supported: paragraphs, headings (shown bold), bullet and numbered lists, fenced code blocks,
 * `inline code`, **bold** and *italic*. Links are shown as their label only (links are off); an
 * image or any HTML stays plain text. GitHub-style pipe tables become a real table.
 */

export type Block =
  | { type: 'p'; text: string }
  | { type: 'gap' }
  | { type: 'heading'; text: string }
  | { type: 'ul' | 'ol'; items: string[] }
  | { type: 'code'; text: string; lang: string }
  | { type: 'table'; align: Align[]; head: string[]; rows: string[][] };

export type Align = 'left' | 'center' | 'right' | null;

const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
const HEADING = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
const BULLET = /^\s{0,3}[-*+]\s+(.*)$/;
const NUMBERED = /^\s{0,3}\d{1,9}[.)]\s+(.*)$/;

const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
/** A separator row cut short while streaming: only pipes, colons, dashes and spaces. */
const PARTIAL_SEPARATOR = /^[\s|:-]*-[\s|:-]*$/;

/** Splits one table row into trimmed cells; `\|` is a literal pipe, outer pipes are optional. */
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i] ?? '';
    if (ch === '\\' && line[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '|') {
      cells.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  const trimmed = cells.map((c) => c.trim());
  if (line.trim().startsWith('|')) trimmed.shift();
  if (trimmed.length > 0 && line.trim().endsWith('|') && !line.trim().endsWith('\\|'))
    trimmed.pop();
  return trimmed;
}

function alignOf(cell: string): Align {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
}

/** Splits text into blocks. An unclosed fence (a streaming answer) runs to the end. */
export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  let paragraph: string[] = [];
  let blanks = 0;
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ type: 'p', text: paragraph.join('\n') });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const fence = FENCE.exec(line);
    if (fence) {
      flush();
      if (blanks > 1 && blocks.length > 0) {
        for (let k = 1; k < blanks; k++) blocks.push({ type: 'gap' });
      }
      blanks = 0;
      const mark = fence[1] ?? '```';
      const body: string[] = [];
      for (i++; i < lines.length; i++) {
        const next = lines[i] ?? '';
        if (next.trim().startsWith(mark) && next.trim().replace(/[`~]/g, '') === '') break;
        body.push(next);
      }
      blocks.push({ type: 'code', text: body.join('\n'), lang: fence[2] ?? '' });
      continue;
    }
    if (line.trim() === '') {
      flush();
      blanks++;
      continue;
    }
    // Extra empty lines (two or more in a row) are kept as one visible empty line each, so a
    // saved introduction keeps its spacing.
    if (blanks > 1 && blocks.length > 0) {
      for (let k = 1; k < blanks; k++) blocks.push({ type: 'gap' });
    }
    blanks = 0;
    const next = lines[i + 1];
    if (line.includes('|') && next !== undefined) {
      const final = i + 1 === lines.length - 1;
      const head = splitRow(line);
      const sepOk =
        SEPARATOR.test(next) && next.includes('-') && splitRow(next).length === head.length;
      if (sepOk || (final && PARTIAL_SEPARATOR.test(next) && next.includes('|'))) {
        flush();
        const seps = splitRow(next);
        const align = head.map((_, c) => (sepOk ? alignOf(seps[c] ?? '') : null));
        const rows: string[][] = [];
        let j = i + 2;
        for (; j < lines.length; j++) {
          const row = lines[j] ?? '';
          if (row.trim() === '' || !row.includes('|')) break;
          const cells = splitRow(row).slice(0, head.length);
          while (cells.length < head.length) cells.push('');
          rows.push(cells);
        }
        blocks.push({ type: 'table', align, head, rows });
        i = j - 1;
        continue;
      }
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', text: heading[1] ?? '' });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      flush();
      const type = bullet ? 'ul' : 'ol';
      const last = blocks[blocks.length - 1];
      if (last && last.type === type) last.items.push(item[1] ?? '');
      else blocks.push({ type, items: [item[1] ?? ''] });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

// code span | bold | italic | link (label only). The first alternative that matches earliest wins.
const INLINE =
  /(`+)([^`]+?)\1|\*\*(?=\S)(.+?)\*\*|(?<![\w*])\*(?=\S)([^*]+?)\*(?![\w*])|\[([^\]]+)\]\([^)\s]*\)/;

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let rest = text;
  let n = 0;
  while (rest !== '') {
    const m = INLINE.exec(rest);
    if (!m) {
      out.push(rest);
      break;
    }
    if (m.index > 0) out.push(rest.slice(0, m.index));
    const key = n++;
    if (m[2] !== undefined) {
      out.push(
        <code key={key} className="md-code">
          {m[2]}
        </code>,
      );
    } else if (m[3] !== undefined) {
      out.push(
        <strong key={key} className="md-strong">
          {inline(m[3])}
        </strong>,
      );
    } else if (m[4] !== undefined) {
      out.push(<em key={key}>{inline(m[4])}</em>);
    } else {
      out.push(<span key={key}>{m[5]}</span>);
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' } as const;

/** The answer text as formatted Markdown. Copying should use the raw text, not this output. */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const blocks = parseMarkdown(text);
  return (
    <div className="grid gap-1.5 text-lg leading-snug break-words text-fg">
      {blocks.map((block, i) => {
        switch (block.type) {
          case 'code':
            return <CodeBlock key={i} code={block.text} lang={block.lang} />;
          case 'table':
            return (
              <div key={i} className="md-table-wrap sub-scroll">
                <table className="md-table">
                  <thead>
                    <tr>
                      {block.head.map((cell, c) => (
                        <th key={c} scope="col" className={ALIGN[block.align[c] ?? 'left']}>
                          {inline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  {block.rows.length > 0 && (
                    <tbody>
                      {block.rows.map((row, r) => (
                        <tr key={r}>
                          {row.map((cell, c) => (
                            <td key={c} className={ALIGN[block.align[c] ?? 'left']}>
                              {inline(cell)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  )}
                </table>
              </div>
            );
          case 'heading':
            return (
              <p key={i} className="md-heading">
                {inline(block.text)}
              </p>
            );
          case 'ul':
          case 'ol': {
            const List = block.type;
            return (
              <List
                key={i}
                className={`md-list grid gap-0.5 pl-6 ${block.type === 'ul' ? 'list-disc' : 'list-decimal'}`}
              >
                {block.items.map((item, j) => (
                  <li key={j}>{inline(item)}</li>
                ))}
              </List>
            );
          }
          case 'gap':
            return <div key={i} aria-hidden className="h-[1lh]" />;
          default:
            return (
              <p
                key={i}
                className={`whitespace-pre-line ${blocks[i - 1]?.type === 'p' ? 'mt-[calc(1lh-0.375rem)]' : ''}`}
              >
                {inline(block.text)}
              </p>
            );
        }
      })}
    </div>
  );
});
