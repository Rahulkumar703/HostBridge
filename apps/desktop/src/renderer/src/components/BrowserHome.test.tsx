// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSED_BROWSER_STATE, type BrowserState } from '@hostbridge/shared';
import { BrowserPane } from './BrowserPane';

const STATE: BrowserState = { ...CLOSED_BROWSER_STATE, open: true, url: 'https://a.example/' };

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setup(state: Partial<BrowserState> = {}, locked = false) {
  const navigate = vi.fn(async (address: string) => !address.startsWith('file:'));
  const view = (next: Partial<BrowserState>) => (
    <BrowserPane
      state={{ ...STATE, ...state, ...next }}
      locked={locked}
      navigate={navigate}
      command={() => undefined}
      setBounds={() => undefined}
      onClose={() => undefined}
    />
  );
  const utils = render(view({}));
  return { navigate, show: (next: Partial<BrowserState>) => utils.rerender(view(next)) };
}

const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
const shown = () => screen.getByTestId('browser-bar').dataset.shown;

describe('the address bar hides itself', () => {
  it('shows briefly, hides, and comes back at the top edge, the strip or keyboard focus', () => {
    const { show } = setup();
    expect(shown()).toBe('true');
    wait(2600);
    expect(shown()).toBe('false');
    expect(screen.getByTestId('browser-bar-strip')).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Address' })).toBeTruthy(); // still reachable

    show({ pointer: 'top' });
    expect(shown()).toBe('true');
    show({ pointer: 'inside' });
    wait(500);
    expect(shown()).toBe('true');
    wait(200);
    expect(shown()).toBe('false');

    fireEvent.mouseEnter(screen.getByTestId('browser-bar'));
    expect(shown()).toBe('true');
    fireEvent.mouseLeave(screen.getByTestId('browser-bar'));
    wait(700);
    expect(shown()).toBe('false');

    act(() => screen.getByRole('textbox', { name: 'Address' }).focus());
    wait(10_000);
    expect(shown()).toBe('true');
    act(() => screen.getByRole('textbox', { name: 'Address' }).blur());
    wait(700);
    expect(shown()).toBe('false');
    wait(100); // the frame that reports the new bounds
    expect(vi.getTimerCount()).toBe(0);

    show({ url: 'https://b.example/' });
    expect(shown()).toBe('true');
  });

  it('stays on the home page and on an error', () => {
    const { show } = setup({ home: true });
    wait(10_000);
    expect(shown()).toBe('true');
    show({ home: false, error: 'load' });
    wait(10_000);
    expect(shown()).toBe('true');
  });

  it('never comes back while locked', () => {
    const { show } = setup({}, true);
    show({ pointer: 'top' });
    expect(screen.getByTestId('browser-bar').hidden).toBe(true);
  });
});

describe('browser home page', () => {
  it('searches, opens the favourites, and says when an address is refused', async () => {
    const { navigate } = setup({ home: true });
    const search = screen.getByRole('textbox', { name: 'Search or type a web address' });
    expect(document.activeElement).toBe(search);
    for (const name of ['ChatGPT', 'YouTube', 'Claude'])
      await act(async () => void fireEvent.click(screen.getByRole('button', { name })));
    expect(navigate.mock.calls).toEqual([
      ['https://chatgpt.com/'],
      ['https://www.youtube.com/'],
      ['https://claude.ai/'],
    ]);
    fireEvent.change(search, { target: { value: 'file:///c:/x' } });
    await act(async () => void fireEvent.submit(search.closest('form')!));
    expect(screen.getByRole('alert').textContent).toBe('Only web addresses can be opened.');
  });

  it('is not drawn while a website shows', () => {
    setup();
    expect(screen.queryByTestId('browser-home')).toBeNull();
  });
});
