// @vitest-environment jsdom
import { cleanup, createEvent, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageInput } from './MessageInput';
import {
  copyRange,
  dropPrefix,
  eraseRange,
  insertAt,
  readMarkup,
  removeRange,
  toPieces,
} from './messageMarkup';

afterEach(cleanup);

/** What a person sees of a text. */
const seen = (text: string) =>
  toPieces(text)
    .filter((p) => !p.hidden)
    .map((p) => p.text)
    .join('');

describe('messageMarkup', () => {
  it('hides the signs and never loses a character', () => {
    const text =
      '## Plan\n- use **DNS** and `dig`\n> *so* ~~no~~\n```js\nlet a = **b**\n```\n***x***';
    expect(
      toPieces(text)
        .map((p) => p.text)
        .join(''),
    ).toBe(text);
    expect(seen(text)).toBe('Plan\nuse DNS and dig\nso no\n```js\nlet a = **b**\n```\nx');
    expect(toPieces('a **b** c').find((p) => p.text === 'b')?.look).toBe('md-strong');
  });

  it('leaves unfinished signs, sums and links as typed', () => {
    for (const text of ['**bold', '2 * 3 * 4', 'snake_case_name', '[a](https://x.y)', '# ', '- ']) {
      expect(seen(text)).toBe(text);
    }
  });

  it('removes signs together with the last of their words', () => {
    expect(removeRange('a **b** c', 4, 5)).toEqual({ text: 'a  c', caret: 2 });
    expect(removeRange('a **bc** d', 5, 6).text).toBe('a **b** d');
    expect(removeRange('**bold** x', 0, 10)).toEqual({ text: '', caret: 0 });
  });

  it('copies a part with its formatting', () => {
    expect(copyRange('a **bold** c', 5, 7)).toBe('**ol**');
    expect(copyRange('- a\n- b', 0, 7)).toBe('- a\n- b');
  });

  it('keeps both halves bold when a line break goes into bold words', () => {
    expect(insertAt('**ab**', 3, 3, '\n').text).toBe('**a**\n**b**');
  });

  it('turns a bullet or heading into a normal line', () => {
    expect(dropPrefix('x\n- a', 4)).toEqual({ text: 'x\na', caret: 2 });
    expect(dropPrefix('- a', 3)).toBeNull();
  });

  it('finds what a delete key takes, past hidden signs', () => {
    const erase = (text: string, at: number, type: string) =>
      removeRange(text, ...eraseRange(text, at, type)).text;
    expect(erase('a **bc**', 8, 'deleteContentBackward')).toBe('a **b**');
    expect(erase('a **bc**', 2, 'deleteContentForward')).toBe('a **c**');
    expect(erase('ok 👍🏽', 7, 'deleteContentBackward')).toBe('ok ');
    expect(erase('one **two** ', 12, 'deleteWordBackward')).toBe('one ');
    expect(erase('one two', 0, 'deleteWordForward')).toBe('two');
    expect(erase('one\ntwo', 4, 'deleteWordBackward')).toBe('onetwo');
    expect(erase('one\ntwo x', 9, 'deleteSoftLineBackward')).toBe('one\n');
    expect(erase('x', 0, 'deleteContentBackward')).toBe('x');
  });

  it('is quick with hostile text', () => {
    const start = performance.now();
    for (const text of [
      '*'.repeat(2000),
      '**a'.repeat(660),
      '`'.repeat(2000),
      '[a]('.repeat(500),
    ]) {
      readMarkup(text);
    }
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

function Box({ onKeyDown, max = 2000 }: { onKeyDown?: () => void; max?: number }) {
  const [value, setValue] = useState('');
  return (
    <>
      <MessageInput
        aria-label="Box"
        placeholder="Write"
        value={value}
        maxLength={max}
        onChange={setValue}
        onKeyDown={onKeyDown}
      />
      <output>{value}</output>
      <button onClick={() => setValue('')}>Send</button>
    </>
  );
}

describe('MessageInput', () => {
  const box = () => screen.getByRole('textbox', { name: 'Box' });
  const value = () => screen.getByRole('status').textContent;
  const input = (inputType: string, data: string | null = null) => {
    const event = new InputEvent('beforeinput', {
      inputType,
      data,
      bubbles: true,
      cancelable: true,
    });
    fireEvent(box(), event);
    expect(event.defaultPrevented).toBe(true);
  };
  const type = (text: string) => [...text].forEach((c) => input('insertText', c));

  it('shows bold once it is closed, and goes on in normal letters', () => {
    render(<Box />);
    box().focus();
    type('**DNS*');
    expect(box().querySelector('.md-strong')).toBeNull();
    type('* now');
    expect(box().querySelector('.md-strong')?.textContent).toBe('DNS');
    expect(value()).toBe('**DNS** now');
  });

  it('undoes and redoes, with a typed word as one step', () => {
    render(<Box />);
    box().focus();
    type('one');
    input('insertLineBreak');
    type('two');
    fireEvent.keyDown(box(), { key: 'z', ctrlKey: true });
    expect(value()).toBe('one\n');
    fireEvent.keyDown(box(), { key: 'y', ctrlKey: true });
    expect(value()).toBe('one\ntwo');
  });

  it('copies Markdown and stops at the limit', () => {
    render(<Box max={9} />);
    box().focus();
    type('**bold** too long');
    expect(value()).toBe('**bold** ');
    window.getSelection()?.selectAllChildren(box());
    const setData = vi.fn();
    fireEvent(box(), createEvent.copy(box(), { clipboardData: { setData } }));
    expect(setData).toHaveBeenCalledWith('text/plain', '**bold** ');
  });

  it('is empty again after sending, and Ctrl+Z does not bring the message back', () => {
    render(<Box />);
    box().focus();
    type('hi');
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(box().textContent).toBe('');
    expect(box().dataset['empty']).toBe('true');
    fireEvent.keyDown(box(), { key: 'z', ctrlKey: true });
    expect(value()).toBe('');
  });
});
