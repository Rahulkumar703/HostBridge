import { memo, type ReactNode } from 'react';
import { CodeBlock } from './code/CodeBlock';

/**
 * A tiny Markdown renderer for chat messages and saved answers. It builds React elements directly (never an HTML
 * string), so there is no raw HTML and nothing to sanitize: text is always escaped by React.
 * Supported: paragraphs, headings (shown bold), bullet and numbered lists (also nested), quotes,
 * dividers, fenced code blocks, `inline code`, **bold**, *italic* and ~~struck~~. Links are off:
 * an answer shows the label only, a chat message also the address, so nobody is misled. An image or any HTML stays plain text. GitHub-style pipe tables become a real table.
 */

export type Block =
  | { type: 'p'; text: string }
  | { type: 'gap' }
  | { type: 'heading'; text: string }
  | { type: 'ul' | 'ol'; start: number; items: ListItem[] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'hr' }
  | { type: 'code'; text: string; lang: string }
  | { type: 'table'; align: Align[]; head: string[]; rows: string[][] };

/** The text beside the bullet, and what is indented under it. */
export interface ListItem {
  text: string;
  blocks: Block[];
}

export type Align = 'left' | 'center' | 'right' | null;

export const FENCE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+#.-]*)\s*$/;
export const HEADING = /^\s{0,3}#{1,6}\s+(\S.*)$/;
export const ITEM = /^(\s*)(?:([-*+])|(\d{1,9})[.)])\s+(\S.*)$/;
export const QUOTE = /^\s{0,3}> ?(.*)$/;
export const DIVIDER = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
/** Quotes and lists inside each other deeper than this stay text (a message may be hostile). */
const MAX_DEPTH = 8;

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

const indentOf = (line: string) => line.length - line.trimStart().length;

/** `## Title ##` closes with signs that are not part of the title. */
function headingText(text: string): string {
  const trimmed = text.trimEnd();
  let end = trimmed.length;
  while (end > 0 && trimmed[end - 1] === '#') end--;
  return end < trimmed.length && /\s/.test(trimmed[end - 1] ?? ' ')
    ? trimmed.slice(0, end).trimEnd()
    : trimmed;
}

/** Reads a list from line `from`: lines indented under an item belong to it. */
function readList(
  lines: readonly string[],
  from: number,
  depth: number,
): { block: Block; next: number } {
  const first = ITEM.exec(lines[from] ?? '');
  const base = first?.[1]?.length ?? 0;
  const type = first?.[2] ? 'ul' : 'ol';
  const found: { text: string; under: string[] }[] = [];
  let i = from;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    const current = found[found.length - 1];
    if (line.trim() === '') {
      let j = i;
      while (j < lines.length && (lines[j] ?? '').trim() === '') j++;
      const after = lines[j];
      const more = after === undefined ? null : ITEM.exec(after);
      const sibling = more !== null && (more[2] ? 'ul' : 'ol') === type;
      if (after === undefined || (indentOf(after) < base + 2 && !sibling)) break;
      if (indentOf(after) >= base + 2) current?.under.push('');
      i = j;
      continue;
    }
    if (current && indentOf(line) >= base + 2) {
      current.under.push(line);
      i++;
      continue;
    }
    const item = DIVIDER.test(line) ? null : ITEM.exec(line);
    if (!item || (item[2] ? 'ul' : 'ol') !== type) break;
    found.push({ text: item[4] ?? '', under: [] });
    i++;
  }
  const items = found.map(({ text, under }) => {
    const margin = Math.min(...under.filter((l) => l !== '').map(indentOf));
    return { text, blocks: parseMarkdown(under.map((l) => l.slice(margin)).join('\n'), depth + 1) };
  });
  return { block: { type, start: Number(first?.[3] ?? 1), items }, next: i };
}

/** Splits text into blocks. An unclosed fence (a streaming answer) runs to the end. */
export function parseMarkdown(source: string, depth = 0): Block[] {
  const blocks: Block[] = [];
  const lines = source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/^\t+/, (tabs) => '    '.repeat(tabs.length)));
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
      blocks.push({ type: 'heading', text: headingText(heading[1] ?? '') });
      continue;
    }
    if (DIVIDER.test(line)) {
      flush();
      blocks.push({ type: 'hr' });
      continue;
    }
    if (depth < MAX_DEPTH && QUOTE.test(line)) {
      flush();
      const quoted: string[] = [];
      for (; i < lines.length; i++) {
        const inside = QUOTE.exec(lines[i] ?? '');
        if (!inside) break;
        quoted.push(inside[1] ?? '');
      }
      i--;
      blocks.push({ type: 'quote', blocks: parseMarkdown(quoted.join('\n'), depth + 1) });
      continue;
    }
    if (depth < MAX_DEPTH && indentOf(line) < 4 && ITEM.test(line)) {
      flush();
      const list = readList(lines, i, depth);
      blocks.push(list.block);
      i = list.next - 1;
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

// code | bold italic | bold | italic | struck | link. The first alternative that matches earliest wins.
export const INLINE =
  /(`+)([^`]+?)\1|\*\*\*(?=\S)(.+?)\*\*\*|\*\*(?=\S)(.+?)\*\*|(?<![\w*])\*(?=\S)([^*]+?)\*(?![\w*])|~~(?=\S)(.+?)~~|\[([^\]]+)\]\(([^)\s]*)\)/;

function inline(text: string, chat: boolean): ReactNode[] {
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
    const [, , code, both, bold, italic, struck, label, address] = m;
    if (code !== undefined) {
      out.push(
        <code key={key} className="md-code">
          {code}
        </code>,
      );
    } else if (both !== undefined || bold !== undefined) {
      const inside = inline(both ?? bold ?? '', chat);
      out.push(
        <strong key={key} className="md-strong">
          {both === undefined ? inside : <em>{inside}</em>}
        </strong>,
      );
    } else if (italic !== undefined) {
      out.push(<em key={key}>{inline(italic, chat)}</em>);
    } else if (struck !== undefined) {
      out.push(<s key={key}>{inline(struck, chat)}</s>);
    } else {
      out.push(
        <span key={key}>
          {label}
          {chat && address && address !== label && ` (${address})`}
        </span>,
      );
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

/** Removes the marks of one line, for previews. */
function plainInline(text: string): string {
  let out = '';
  let rest = text;
  for (let m = INLINE.exec(rest); m; m = INLINE.exec(rest)) {
    const inside = m[2] ?? m[7];
    out += rest.slice(0, m.index);
    out += inside ?? plainInline(m[3] ?? m[4] ?? m[5] ?? m[6] ?? '');
    rest = rest.slice(m.index + m[0].length);
  }
  return out + rest;
}

/** One line of plain words for the chat list. */
export function markdownToText(source: string): string {
  const words = (blocks: readonly Block[]): string[] =>
    blocks.flatMap((block) => {
      switch (block.type) {
        case 'p':
        case 'heading':
          return [plainInline(block.text)];
        case 'code':
          return [block.text];
        case 'ul':
        case 'ol':
          return block.items.flatMap((item) => [plainInline(item.text), ...words(item.blocks)]);
        case 'quote':
          return words(block.blocks);
        case 'table':
          return [block.head, ...block.rows].map((row) => row.map(plainInline).join(' '));
        default:
          return [];
      }
    });
  // The list shows one short line.
  return words(parseMarkdown(source.slice(0, 300)))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' } as const;

function Blocks({ blocks, chat }: { blocks: readonly Block[]; chat: boolean }) {
  return (
    <>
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
                          {inline(cell, chat)}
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
                              {inline(cell, chat)}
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
                {inline(block.text, chat)}
              </p>
            );
          case 'quote':
            return (
              <blockquote key={i} className="md-quote grid gap-1.5">
                <Blocks blocks={block.blocks} chat={chat} />
              </blockquote>
            );
          case 'hr':
            return <hr key={i} className="md-hr" />;
          case 'ul':
          case 'ol': {
            const List = block.type;
            return (
              <List
                key={i}
                {...(block.type === 'ol' && block.start !== 1 ? { start: block.start } : {})}
                className={`md-list grid gap-0.5 pl-6 ${block.type === 'ul' ? 'list-disc' : 'list-decimal'}`}
              >
                {block.items.map((item, j) => (
                  <li key={j}>
                    {inline(item.text, chat)}
                    {item.blocks.length > 0 && (
                      <div className="mt-0.5 grid gap-1">
                        <Blocks blocks={item.blocks} chat={chat} />
                      </div>
                    )}
                  </li>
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
                className={`${chat ? 'whitespace-pre-wrap' : 'whitespace-pre-line'} ${blocks[i - 1]?.type === 'p' ? 'mt-[calc(1lh-0.375rem)]' : ''}`}
              >
                {inline(block.text, chat)}
              </p>
            );
        }
      })}
    </>
  );
}

/**
 * Text as formatted Markdown. Copying should use the raw text, not this output. `chat`: inside a
 * message bubble, with the bubble's own size and ink.
 */
export const Markdown = memo(function Markdown({
  text,
  chat = false,
}: {
  text: string;
  chat?: boolean;
}) {
  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)] gap-1.5 break-words ${chat ? 'md-chat' : 'text-lg leading-snug text-fg'}`}
    >
      <Blocks blocks={parseMarkdown(text)} chat={chat} />
    </div>
  );
});
