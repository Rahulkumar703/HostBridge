/**
 * Text copied from a web page (a ChatGPT answer selected with the mouse, for example) arrives as
 * formatted HTML plus plain text without the formatting. This turns the HTML into the Markdown the
 * chat shows (components/Markdown.tsx). The HTML is only read: it is parsed into a separate
 * document that runs no scripts and loads nothing, and only text comes out.
 */

/** Larger pastes stay plain text (a message holds 2000 characters anyway). */
const HTML_MAX = 500_000;

/** Without one of these the HTML has no formatting worth keeping (an editor's colours, a link). */
const FORMATTED = 'h1,h2,h3,h4,h5,h6,ul,ol,pre,code,blockquote,table,strong,b,em,i,del,s,hr';
const BLOCKS =
  'address,article,aside,blockquote,div,dl,dt,dd,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,ul';
const SKIPPED = 'button,svg,script,style,noscript,template,input,select,textarea,img,head,title';

/** Marks that only Markdown source has. ChatGPT's own Copy button puts the source in the text. */
const SOURCE_MARKS = [
  /\*\*\S/,
  /```/,
  /`[^`\n]+`/,
  /^#{1,6} /m,
  /^ {0,3}[-*+] /m,
  /^\|.+\|[ \t]*$/m,
];

const isElement = (node: Node): node is Element => node.nodeType === 1;

/** Puts marks around the words, keeping spaces at the ends outside ("**a** b", never "**a **b"). */
function wrap(text: string, mark: string): string {
  const inner = text.trim();
  if (!inner) return text;
  const at = text.indexOf(inner);
  return `${text.slice(0, at)}${mark}${inner}${mark}${text.slice(at + inner.length)}`;
}

/** Google Docs wraps everything in a <b> that is not bold. */
const reallyBold = (el: Element) =>
  !/font-weight:\s*(normal|[1-4]00)/.test(el.getAttribute('style') ?? '');

/** The text of code, where a line break may be a <br>. */
function rawText(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (!isElement(node) || node.matches('button,svg')) return '';
  if (node.matches('br')) return '\n';
  return [...node.childNodes].map(rawText).join('');
}

function inline(node: Node): string {
  if (node.nodeType === 3) return (node.nodeValue ?? '').replace(/\s+/g, ' ');
  if (!isElement(node) || node.matches(SKIPPED)) return '';
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return '\n';
  if (tag === 'code' || tag === 'kbd') {
    const code = rawText(node).trim();
    return code ? (code.includes('`') ? `\`\`${code}\`\`` : `\`${code}\``) : '';
  }
  // A formula is there twice (drawn and as its source): the source once.
  if (node.classList.contains('katex')) {
    return node.querySelector('annotation')?.textContent ?? node.textContent;
  }
  const text = [...node.childNodes].map(inline).join('');
  if (tag === 'strong' || tag === 'b') return reallyBold(node) ? wrap(text, '**') : text;
  if (tag === 'em' || tag === 'i') return wrap(text, '*');
  if (tag === 'del' || tag === 's') return wrap(text, '~~');
  if (tag === 'a') {
    const href = node.getAttribute('href') ?? '';
    const label = text.trim();
    return /^https?:\/\/[^\s()]+$/.test(href) && label && label !== href
      ? `[${label}](${href})`
      : text;
  }
  return text;
}

const tidy = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/ {2,}/g, ' ').trim())
    .join('\n')
    .trim();

function table(el: Element): string {
  const rows = [...el.querySelectorAll('tr')].map((tr) =>
    [...tr.querySelectorAll('th,td')].map((cell) =>
      tidy(inline(cell)).replace(/\n+/g, ' ').replace(/\|/g, '\\|'),
    ),
  );
  const width = Math.max(0, ...rows.map((row) => row.length));
  if (width === 0) return '';
  const line = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cells[i] ?? '').join(' | ')} |`;
  const [head = [], ...body] = rows;
  return [line(head), line(Array<string>(width).fill('---')), ...body.map(line)].join('\n');
}

function list(el: Element): string {
  let number = Number(el.getAttribute('start') ?? 1) || 1;
  const out: string[] = [];
  for (const item of el.children) {
    // Some pages put a nested list beside the item instead of inside it.
    const nested = item.matches('ul,ol');
    if (!nested && !item.matches('li')) continue;
    const marker = el.matches('ol') ? `${number}. ` : '- ';
    const pad = ' '.repeat(marker.length);
    const body = (nested ? list(item) : blocks(item).join('\n')).replace(
      /\n(?=[^\n])/g,
      `\n${pad}`,
    );
    if (!body.trim()) continue;
    if (!nested) number++;
    out.push(`${nested ? pad : marker}${body}`);
  }
  return out.join('\n');
}

function block(el: Element): string[] {
  const tag = el.tagName.toLowerCase();
  if (tag === 'pre') {
    const code = el.querySelector('code') ?? el.querySelector('.cm-content') ?? el;
    const lang = /(?:^|\s)language-([\w+#.-]+)/.exec(code.className)?.[1] ?? '';
    const text = rawText(code).replace(/\n+$/, '');
    const fence = text.includes('```') ? '````' : '```';
    return text.trim() ? [`${fence}${lang}\n${text}\n${fence}`] : [];
  }
  if (tag === 'hr') return ['---'];
  if (/^h[1-6]$/.test(tag)) {
    const text = tidy(inline(el)).replace(/\n+/g, ' ');
    return text ? [`${'#'.repeat(Number(tag[1]))} ${text}`] : [];
  }
  if (tag === 'ul' || tag === 'ol') return [list(el)];
  if (tag === 'table') return [table(el)];
  if (tag === 'blockquote') {
    const text = blocks(el).join('\n\n');
    return text ? [text.replace(/^/gm, '> ').replace(/^> $/gm, '>')] : [];
  }
  return blocks(el);
}

/** The blocks inside an element; loose text and inline elements next to each other are one. */
function blocks(parent: Element): string[] {
  const out: string[] = [];
  let run = '';
  const flush = () => {
    const text = tidy(run);
    if (text) out.push(text);
    run = '';
  };
  for (const node of parent.childNodes) {
    if (isElement(node) && !node.matches(SKIPPED)) {
      if (node.matches(BLOCKS) || node.querySelector(BLOCKS)) {
        flush();
        out.push(...block(node).filter((b) => b !== ''));
        continue;
      }
    }
    run += inline(node);
  }
  flush();
  return out;
}

export function htmlToMarkdown(html: string): string {
  return blocks(new DOMParser().parseFromString(html, 'text/html').body).join('\n\n');
}

/** The Markdown to insert for a paste, or null when the plain text is right as it is. */
export function pastedMarkdown(plain: string, html: string): string | null {
  if (!html || html.length > HTML_MAX) return null;
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  if (!body.querySelector(FORMATTED)) return null;
  const shown = body.textContent;
  if (SOURCE_MARKS.some((mark) => mark.test(plain) && !mark.test(shown))) return null;
  // One cell or one row or column of a spreadsheet is just text.
  const only = body.querySelectorAll('table');
  const rows = only[0]?.querySelectorAll('tr') ?? [];
  if (
    only.length === 1 &&
    (rows.length < 2 || (rows[0]?.children.length ?? 0) < 2) &&
    shown.trim() === (only[0]?.textContent ?? '').trim()
  ) {
    return null;
  }
  return blocks(body).join('\n\n') || null;
}
