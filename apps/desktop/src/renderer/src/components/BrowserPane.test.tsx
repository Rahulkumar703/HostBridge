// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSED_BROWSER_STATE, type BrowserState } from '@hostbridge/shared';
import { BrowserPane } from './BrowserPane';
import { Dialog } from './ui/Dialog';

const STATE: BrowserState = {
  ...CLOSED_BROWSER_STATE,
  open: true,
  url: 'https://chatgpt.com/',
  title: 'ChatGPT',
  loading: false,
  canGoBack: false,
  canGoForward: true,
  error: null,
  pasteMode: 'off',
  pasteStatus: 'off',
};

let frames: Array<() => void> = [];
let rect = { left: 10.4, top: 20.6, width: 300.2, height: 200 };
const flush = () =>
  act(() => {
    for (const run of frames.splice(0)) run();
  });

beforeEach(() => {
  frames = [];
  rect = { left: 10.4, top: 20.6, width: 300.2, height: 200 };
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => rect as DOMRect);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(state: Partial<BrowserState> = {}) {
  const props = {
    navigate: vi.fn(async (address: string) => !address.startsWith('file:')),
    command: vi.fn(),
    setBounds: vi.fn(),
    onClose: vi.fn(),
  };
  const view = (next: Partial<BrowserState>, extra: React.ReactNode = null, hidden = false) => (
    <>
      <BrowserPane {...props} state={{ ...STATE, ...state, ...next }} hidden={hidden} />
      {extra}
    </>
  );
  const utils = render(view({}));
  return { ...props, ...utils, view };
}

const address = () => screen.getByRole('textbox', { name: 'Address' }) as HTMLInputElement;

describe('BrowserPane bounds', () => {
  it('reports whole pixels, only when they change, and null on unmount', () => {
    const { setBounds, rerender, view, unmount } = setup();
    flush();
    expect(setBounds.mock.calls).toEqual([[{ x: 10, y: 21, width: 300, height: 200 }]]);
    rerender(view({ title: 'other' }));
    fireEvent(window, new Event('resize'));
    flush();
    expect(setBounds).toHaveBeenCalledTimes(1);
    rect = { ...rect, top: 50 };
    fireEvent(window, new Event('resize'));
    fireEvent(window, new Event('resize'));
    expect(frames).toHaveLength(1);
    flush();
    expect(setBounds).toHaveBeenLastCalledWith({ x: 10, y: 50, width: 300, height: 200 });
    unmount();
    expect(setBounds).toHaveBeenLastCalledWith(null);
    expect(setBounds).toHaveBeenCalledTimes(3);
  });

  it('is null when the box has no size or is hidden', () => {
    const { setBounds, rerender, view } = setup();
    flush();
    rerender(view({}, null, true));
    flush();
    expect(setBounds).toHaveBeenLastCalledWith(null);
    rerender(view({}));
    flush();
    expect(setBounds).toHaveBeenLastCalledWith(expect.objectContaining({ width: 300 }));
    rect = { ...rect, height: 0 };
    fireEvent(window, new Event('resize'));
    flush();
    expect(setBounds).toHaveBeenLastCalledWith(null);
  });

  it('hides the website while a real Dialog is open and shows it again after', () => {
    const { setBounds, rerender, view } = setup();
    flush();
    rerender(
      view(
        {},
        <Dialog title="Question" onClose={() => undefined}>
          text
        </Dialog>,
      ),
    );
    flush();
    expect(setBounds).toHaveBeenLastCalledWith(null);
    rerender(view({}));
    flush();
    expect(setBounds).toHaveBeenLastCalledWith(expect.objectContaining({ width: 300 }));
  });

  it.each([
    ['load', 'Could not open the page.', 'Try again'],
    ['crashed', 'The page stopped.', 'Reload'],
  ] as const)('shows the %s error with the website hidden', (error, text, button) => {
    const { setBounds, command } = setup({ error });
    flush();
    expect(screen.getByText(text)).toBeTruthy();
    expect(setBounds).toHaveBeenLastCalledWith(null);
    const retry = screen
      .getAllByRole('button', { name: button })
      .find((el) => el.textContent === button)!;
    fireEvent.click(retry);
    expect(command).toHaveBeenCalledWith('reload');
  });
});

describe('BrowserPane bar', () => {
  it('keeps what is being typed, opens with Enter and restores with Escape', async () => {
    const { rerender, view, navigate } = setup();
    expect(address().value).toBe('https://chatgpt.com/');
    fireEvent.focus(address());
    expect(address().selectionEnd).toBe(address().value.length);
    fireEvent.change(address(), { target: { value: 'example.org' } });
    rerender(view({ url: 'https://chatgpt.com/c/1' }));
    expect(address().value).toBe('example.org');
    fireEvent.keyDown(address(), { key: 'Escape' });
    expect(address().value).toBe('https://chatgpt.com/c/1');
    fireEvent.change(address(), { target: { value: 'example.org' } });
    await act(async () => {
      fireEvent.submit(address().closest('form')!);
    });
    expect(navigate).toHaveBeenCalledWith('example.org');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when an address may not be opened', async () => {
    setup();
    fireEvent.change(address(), { target: { value: 'file:///c:/x' } });
    await act(async () => {
      fireEvent.submit(address().closest('form')!);
    });
    expect(screen.getByRole('alert').textContent).toBe('Only web addresses can be opened.');
  });

  it('sends the commands and leaves with "Back to call view"', () => {
    const { command, onClose } = setup();
    expect((screen.getByRole('button', { name: 'Back' }) as HTMLButtonElement).disabled).toBe(true);
    for (const name of ['Forward', 'Reload', 'Home page'])
      fireEvent.click(screen.getByRole('button', { name }));
    expect(command.mock.calls).toEqual([['forward'], ['reload'], ['home']]);
    fireEvent.click(screen.getByRole('button', { name: 'Back to call view' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('hides again when the mouse is back on the website, also if that was reported before', () => {
    vi.useFakeTimers();
    try {
      const { rerender, view } = setup({ pointer: 'inside' });
      const bar = screen.getByTestId('browser-bar');
      fireEvent.mouseEnter(bar);
      act(() => vi.advanceTimersByTime(5000));
      expect(bar.dataset['shown']).toBe('true');
      // The report that the mouse left the website and the one that it is back arrived as one.
      rerender(view({ pointer: 'inside' }));
      act(() => vi.advanceTimersByTime(5000));
      expect(bar.dataset['shown']).toBe('false');
    } finally {
      vi.useRealTimers();
    }
  });
});
