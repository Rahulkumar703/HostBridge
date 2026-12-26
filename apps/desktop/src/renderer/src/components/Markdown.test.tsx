// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Markdown, markdownToText, parseMarkdown } from './Markdown';

afterEach(cleanup);

describe('Markdown', () => {
  it('renders bold, code, lists and fenced code', () => {
    const { container } = render(
      <Markdown text={'Use **DNS** with `dig`.\n\n- one\n- two\n\n```js\nconst a = 1;\n```'} />,
    );
    expect(container.querySelector('strong')?.textContent).toBe('DNS');
    expect(container.querySelectorAll('code')).toHaveLength(2);
    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.querySelector('pre')?.textContent).toBe('const a = 1;');
  });

  it('never makes HTML or links from the text', () => {
    const { container } = render(
      <Markdown text={'<img src=x onerror=alert(1)> [click](javascript:alert(1))'} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(container.textContent).toContain('click');
    expect(container.textContent).not.toContain('javascript:');
  });

  it('keeps an unclosed fence as code while streaming', () => {
    expect(parseMarkdown('```\nlet x')).toEqual([{ type: 'code', text: 'let x', lang: '' }]);
  });
});

describe('Markdown tables', () => {
  const TABLE = [
    '| Feature | HashMap | ConcurrentHashMap |',
    '|---------|-------------|-----------------------|',
    '| **Thread safety** | No | Yes, safe for concurrent reads/writes |',
    '| Null keys | One allowed | Not allowed |',
  ].join('\n');

  it('parses the header, separator and rows', () => {
    const [block] = parseMarkdown(TABLE);
    expect(block).toEqual({
      type: 'table',
      align: [null, null, null],
      head: ['Feature', 'HashMap', 'ConcurrentHashMap'],
      rows: [
        ['**Thread safety**', 'No', 'Yes, safe for concurrent reads/writes'],
        ['Null keys', 'One allowed', 'Not allowed'],
      ],
    });
  });

  it('renders a real table with inline formatting and no raw pipes', () => {
    const { container } = render(<Markdown text={TABLE} />);
    expect(container.querySelectorAll('th')).toHaveLength(3);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(container.querySelector('td strong')?.textContent).toBe('Thread safety');
    expect(container.textContent).not.toContain('|');
  });

  it('reads alignment, escaped pipes and pads ragged rows', () => {
    const [block] = parseMarkdown('a | b | c\n:--|:-:|--:\nx \\| y | 2\n1 | 2 | 3 | 4');
    expect(block).toMatchObject({
      align: ['left', 'center', 'right'],
      rows: [
        ['x | y', '2', ''],
        ['1', '2', '3'],
      ],
    });
  });

  it('keeps text around the table and ends it at a blank line', () => {
    const blocks = parseMarkdown('Intro\n| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter');
    expect(blocks.map((b) => b.type)).toEqual(['p', 'table', 'p']);
  });

  it('does not treat a lone pipe line as a table', () => {
    expect(parseMarkdown('a | b\nnot a separator')[0]?.type).toBe('p');
  });

  it('survives every streaming prefix without throwing', () => {
    const full = TABLE;
    for (let n = 1; n <= full.length; n++) {
      expect(() => render(<Markdown text={full.slice(0, n)} />)).not.toThrow();
      cleanup();
    }
    const half = parseMarkdown(full.slice(0, full.indexOf('Yes') + 3));
    expect(half[0]).toMatchObject({ type: 'table' });
    const noBody = parseMarkdown('| A | B |\n|---');
    expect(noBody[0]).toMatchObject({ type: 'table', head: ['A', 'B'], rows: [] });
  });

  it('keeps extra empty lines as gaps and spaces paragraphs like an empty line', () => {
    expect(parseMarkdown('Hi\n\n\nThere')).toEqual([
      { type: 'p', text: 'Hi' },
      { type: 'gap' },
      { type: 'p', text: 'There' },
    ]);
    expect(parseMarkdown('Hi\n\nThere')).toEqual([
      { type: 'p', text: 'Hi' },
      { type: 'p', text: 'There' },
    ]);
    const { container } = render(<Markdown text={'One\n\nTwo'} />);
    const paragraphs = container.querySelectorAll('p');
    expect(paragraphs[1]?.className).toContain('mt-[calc(1lh-0.375rem)]');
  });
});

describe('Markdown in chat', () => {
  const show = (text: string) => render(<Markdown text={text} chat />).container;

  it('nests lists, and a numbered list goes on after what is indented under an item', () => {
    const box = show('1. First\n   - a\n   - b\n\n   ```js\n   let x;\n   ```\n2. Second');
    const top = box.querySelectorAll('.md-chat > ol');
    expect(top).toHaveLength(1);
    expect(top[0]?.children).toHaveLength(2);
    expect(box.querySelectorAll('ol > li ul > li')).toHaveLength(2);
    expect(box.querySelector('ol > li pre')?.textContent).toBe('let x;');
  });

  it('starts a numbered list at its own number', () => {
    expect(show('3. Third').querySelector('ol')?.getAttribute('start')).toBe('3');
  });

  it('shows quotes, dividers, struck and bold italic text', () => {
    const box = show('> **note**\n> more\n\n---\n\n~~old~~ ***both***');
    expect(box.querySelector('blockquote strong')?.textContent).toBe('note');
    expect(box.querySelector('hr')).not.toBeNull();
    expect(box.querySelector('s')?.textContent).toBe('old');
    expect(box.querySelector('strong em')?.textContent).toBe('both');
  });

  it('shows the address of a link in words, never as a link', () => {
    const box = show('[Bank](https://evil.example/x)');
    expect(box.textContent).toBe('Bank (https://evil.example/x)');
    expect(box.querySelector('a')).toBeNull();
  });

  it('leaves everyday text alone', () => {
    for (const text of ['2*3*4', 'a_b_c __init__', 'C:\\Users\\me', '#1 and #fun', '-5 degrees']) {
      expect(show(text).textContent).toBe(text);
      cleanup();
    }
  });

  it('stays quick with hostile text', () => {
    const texts = [
      '>'.repeat(2000),
      '- '.repeat(1000),
      `# a${' '.repeat(1996)}b`,
      '['.repeat(2000),
      '**a '.repeat(500),
      '`'.repeat(2000),
      '~~a'.repeat(660),
      `|${' '.repeat(990)}x\n-${' '.repeat(990)}|x`,
      Array.from({ length: 60 }, (_, i) => `${' '.repeat(i)}- x`).join('\n'),
    ];
    const start = performance.now();
    for (const text of texts) {
      show(text);
      markdownToText(text);
    }
    expect(performance.now() - start).toBeLessThan(1500);
  });

  it('makes one plain line for the chat list', () => {
    expect(markdownToText('## Plan\n\n- **one** `x`\n- [two](https://a.b)\n\n---\nend')).toBe(
      'Plan one x two end',
    );
  });
});
