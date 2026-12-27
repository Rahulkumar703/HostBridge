// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Composer } from './messaging/Composer';
import { htmlToMarkdown, pastedMarkdown } from './pasteMarkdown';

afterEach(cleanup);

/** The shape of a ChatGPT answer selected on the page. */
const ANSWER = `<!--StartFragment--><div class="markdown prose"><h2>Plan</h2>
<p>Use <strong>DNS </strong>and <code>dig</code>, <em>please</em>.<br>Next line.</p>
<ol><li><p>First</p><ul><li>a</li><li>b</li></ul></li><li><p>Second</p></li></ol>
<pre><div><span>python</span><button>Copy code</button></div><div><code class="hljs language-python"><span>def</span> f():
    return 1
</code></div></pre>
<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td>1|2</td><td><strong>3</strong></td></tr></tbody></table>
<blockquote><p>Quote</p></blockquote><hr><p>See <a href="https://a.example/x">docs</a>.</p></div>`;

const MARKDOWN = [
  '## Plan',
  'Use **DNS** and `dig`, *please*.\nNext line.',
  '1. First\n   - a\n   - b\n2. Second',
  '```python\ndef f():\n    return 1\n```',
  '| A | B |\n| --- | --- |\n| 1\\|2 | **3** |',
  '> Quote',
  '---',
  'See [docs](https://a.example/x).',
].join('\n\n');

const NO_CAPTIONS = { codes: [], api: undefined, send: async () => undefined };

describe('htmlToMarkdown', () => {
  it('keeps the formatting of a ChatGPT answer', () => {
    expect(htmlToMarkdown(ANSWER)).toBe(MARKDOWN);
  });

  it('writes a formula once', () => {
    const html =
      '<p>So <span class="katex"><span class="katex-mathml"><math><semantics><mi>x</mi><annotation encoding="application/x-tex">x^2</annotation></semantics></math></span><span class="katex-html">x2</span></span></p>';
    expect(htmlToMarkdown(html)).toBe('So x^2');
  });

  it('takes no scripts and no odd addresses', () => {
    expect(
      htmlToMarkdown('<p><b>a</b><script>b()</script><a href="javascript:x()">c</a></p>'),
    ).toBe('**a**c');
  });
});

describe('pastedMarkdown', () => {
  it('uses the text itself when it already is Markdown (the Copy button of ChatGPT)', () => {
    expect(pastedMarkdown('Use **DNS**', '<p>Use <strong>DNS</strong></p>')).toBeNull();
  });

  it('leaves text without formatting, from editors and single cells alone', () => {
    expect(pastedMarkdown('a', '')).toBeNull();
    expect(pastedMarkdown('let a', '<div style="color:red"><span>let a</span></div>')).toBeNull();
    expect(pastedMarkdown('5', '<table><tr><td>5</td></tr></table>')).toBeNull();
    expect(pastedMarkdown('a', '<b style="font-weight:normal"><p>a</p></b>')).toBe('a');
  });
});

describe('pasting into the message box', () => {
  const paste = (html: string, plain: string) => {
    const box = screen.getByRole('textbox', { name: 'Message Bobby' });
    const data = { getData: (type: string) => (type === 'text/html' ? html : plain) };
    const event = createEvent.paste(box, { clipboardData: data });
    fireEvent(box, event);
    return { box, event };
  };

  it('inserts Markdown at the cursor and sends it with its line breaks', () => {
    const onSend = vi.fn();
    render(<Composer captions={NO_CAPTIONS} name="Bobby" onSend={onSend} />);
    const { box } = paste(ANSWER, 'Plan Use DNS');
    expect(box.textContent).toBe(MARKDOWN);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledWith(MARKDOWN);
  });

  it('says so when the text does not fit', () => {
    render(<Composer captions={NO_CAPTIONS} name="Bobby" onSend={vi.fn()} max={300} />);
    const { box } = paste(`<p><b>${'word '.repeat(100)}</b></p>`, 'word');
    expect(box.textContent.length).toBe(300);
    expect(screen.getByRole('status').textContent).toContain('did not fit');
  });

  it('pastes plain text as it is', () => {
    render(<Composer captions={NO_CAPTIONS} name="Bobby" onSend={vi.fn()} />);
    expect(paste('', 'hello\r\nyou').box.textContent).toBe('hello\nyou');
  });
});
