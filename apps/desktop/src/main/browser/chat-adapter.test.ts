// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildCancelScript,
  buildChatScript,
  type ChatCall,
  FOLLOW_RESULT_SCRIPT,
  isFollowResult,
} from './chat-adapter';

interface Element {
  textContent: string;
  value: string;
  disabled: boolean;
  focus(): void;
  append(text: string): void;
  remove(): void;
  addEventListener(name: string, listener: () => void): void;
}
// The main process is compiled without DOM types.
const dom = globalThis as unknown as {
  location: { origin: string };
  document: {
    body: { innerHTML: string };
    activeElement: unknown;
    execCommand: unknown;
    querySelector(selector: string): Element;
  };
};
const $ = (selector: string) => dom.document.querySelector(selector);

const run = (over: Partial<ChatCall> = {}): Promise<unknown> => {
  const call = {
    text: 'hello',
    origin: dom.location.origin,
    deadline: Date.now() + 3000,
    id: 1,
    ...over,
  };
  return Promise.resolve((0, eval)(buildChatScript(call)));
};

let sent: string[];

function page(extra = '', composer = '<div id="prompt-textarea" contenteditable="true"></div>') {
  dom.document.body.innerHTML = `<input id="other"><form>${composer}${extra}
    <button type="button" data-testid="send-button" disabled>Send</button></form>`;
  $('[data-testid="send-button"]').addEventListener('click', () => {
    sent.push($('#prompt-textarea').textContent);
  });
}

beforeEach(() => {
  sent = [];
  vi.useRealTimers();
  // jsdom has no editing commands: append at the end, as a caret at the end would.
  dom.document.execCommand = (_name: string, _ui: boolean, text: string) => {
    $('#prompt-textarea').append(text);
    const button = $('[data-testid="send-button"]') as Element | null;
    if (button) button.disabled = false;
    return true;
  };
  page();
});

describe('chat page script', () => {
  it('sends once, and gives the focused field its focus back', async () => {
    $('#other').focus();
    expect(await run()).toBe('ok');
    expect(sent).toEqual(['hello']);
    expect(dom.document.activeElement).toBe($('#other'));
  });

  it('says how following the question ended, never with page text', async () => {
    vi.useFakeTimers();
    const ended = async (ms: number) => {
      const result: unknown = (0, eval)(FOLLOW_RESULT_SCRIPT);
      await vi.advanceTimersByTimeAsync(ms);
      return result;
    };
    expect(await run({ id: 5 })).toBe('ok');
    expect(await ended(10_500)).toBe('no-question'); // this page never shows it
    page();
    expect(await run({ id: 6 })).toBe('ok');
    (0, eval)(buildCancelScript(6));
    expect(await ended(500)).toBe('stopped');
    expect(vi.getTimerCount()).toBe(0);
    expect(isFollowResult('on-top')).toBe(true);
    expect(isFollowResult('some page text')).toBe(false);
    (0, eval)(buildCancelScript(0));
  });

  it('never touches a draft', async () => {
    $('#prompt-textarea').textContent = 'draft';
    expect(await run()).toBe('draft');
    expect($('#prompt-textarea').textContent).toBe('draft');
    expect(sent).toEqual([]);
  });

  it.each([
    '<button type="button" data-testid="stop-button">x</button>',
    '<button type="button" aria-label="Stop answering">x</button>',
  ])('waits while answering', async (stop) => {
    page(stop);
    expect(await run()).toBe('busy');
  });

  it('treats an attached file without text as a draft', async () => {
    $('[data-testid="send-button"]').disabled = false;
    expect(await run()).toBe('draft');
    expect($('#prompt-textarea').textContent).toBe('');
    expect(sent).toEqual([]);
  });

  it('ignores look-alike buttons outside the message form', async () => {
    dom.document.body.innerHTML += '<button aria-label="Stop video">x</button>';
    $('[data-testid="send-button"]').addEventListener('click', () => undefined);
    expect(await run()).toBe('ok');
  });

  it('says when no send button becomes usable', async () => {
    $('[data-testid="send-button"]').remove();
    expect(await run()).toBe('no-send-button');
    expect($('#prompt-textarea').textContent).toBe('hello');
  });

  it.each(['cancelled', 'typed', 'late'])('does not press send after waiting: %s', async (why) => {
    // The button becomes usable only later.
    dom.document.execCommand = (_name: string, _ui: boolean, text: string) => {
      $('#prompt-textarea').append(text);
      return true;
    };
    const id = 100;
    const result = run({ id, deadline: Date.now() + (why === 'late' ? 40 : 3000) });
    if (why === 'cancelled') (0, eval)(buildCancelScript(id));
    if (why === 'typed') $('#prompt-textarea').append(' and me');
    const button = $('[data-testid="send-button"]');
    setTimeout(() => (button.disabled = false), 60);
    expect(await result).toBe('no-send-button');
    expect(sent).toEqual([]);
    (0, eval)(buildCancelScript(0));
  });

  it('does nothing on the wrong page, too late, or without a message box', async () => {
    expect(await run({ origin: 'https://chatgpt.com' })).toBe('wrong-page');
    expect(await run({ deadline: Date.now() - 1 })).toBe('expired');
    expect($('#prompt-textarea').textContent).toBe('');
    dom.document.body.innerHTML = '<textarea></textarea>';
    expect(await run()).toBe('no-composer');
  });

  it('fills a plain textarea when editing commands do nothing', async () => {
    dom.document.execCommand = () => false;
    page('', '<textarea id="prompt-textarea" name="prompt-textarea"></textarea>');
    $('#prompt-textarea').addEventListener('input', () => {
      $('[data-testid="send-button"]').disabled = false;
    });
    expect(await run()).toBe('ok');
    expect($('#prompt-textarea').value).toBe('hello');
  });

  it('passes the text as data, so it cannot become script', async () => {
    const text = '"); document.body.innerHTML = ""; ("</script>`${1}';
    expect(await run({ text })).toBe('ok');
    expect(sent).toEqual([text]);
  });
});
