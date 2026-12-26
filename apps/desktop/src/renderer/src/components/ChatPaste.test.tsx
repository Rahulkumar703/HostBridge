// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLOSED_BROWSER_STATE,
  DEFAULT_BROWSER_PREFS,
  type BrowserPrefs,
  type BrowserPrefsUpdate,
  type BrowserState,
} from '@hostbridge/shared';
import { BrowserPane } from './BrowserPane';
import { ChatPasteSettings } from './ChatPaste';

const NAME = 'Subtitles to ChatGPT';

let prefs: BrowserPrefs;
let listeners: Array<(state: BrowserState) => void>;
const push = (state: Partial<BrowserState>) =>
  act(() => {
    for (const listener of listeners) listener({ ...CLOSED_BROWSER_STATE, open: true, ...state });
  });
const bridge = {
  getPrefs: vi.fn(async () => prefs),
  setPrefs: vi.fn(async (update: BrowserPrefsUpdate) => (prefs = { ...prefs, ...update })),
  onState: (listener: (state: BrowserState) => void) => {
    listeners.push(listener);
    return () => {
      listeners = listeners.filter((item) => item !== listener);
    };
  },
};

beforeEach(() => {
  prefs = { ...DEFAULT_BROWSER_PREFS };
  listeners = [];
  vi.clearAllMocks();
  Object.defineProperty(window, 'hostbridge', {
    configurable: true,
    value: { browser: bridge },
  });
});
afterEach(cleanup);

const pane = (state: Partial<BrowserState> = {}, subtitlesOn = true) => (
  <BrowserPane
    state={{ ...CLOSED_BROWSER_STATE, open: true, ...state }}
    subtitlesOn={subtitlesOn}
    navigate={async () => true}
    command={() => undefined}
    setBounds={() => undefined}
    onClose={() => undefined}
  />
);
const button = () => screen.getByRole('button', { name: NAME });
const click = (element: HTMLElement) =>
  act(async () => {
    fireEvent.click(element);
  });
const confirm = (name: string) => click(screen.getByRole('button', { name }));

describe('subtitles to ChatGPT, browser bar', () => {
  it('is absent without the browser bridge', () => {
    Object.defineProperty(window, 'hostbridge', { configurable: true, value: {} });
    render(pane({ pasteMode: 'send', pasteStatus: 'draft' }));
    expect(screen.queryByRole('button', { name: NAME })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is a toggle that asks once, then saves in one call', async () => {
    render(pane());
    expect(button().getAttribute('aria-pressed')).toBe('false');
    await click(button());
    expect(bridge.setPrefs).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog', { name: 'Send subtitles to ChatGPT?' });
    expect(dialog.textContent).not.toContain('Paste only');
    await confirm('Turn on');
    expect(bridge.setPrefs.mock.calls).toEqual([
      [{ pasteMode: 'send', pasteNoticeAccepted: true }],
    ]);
    await click(button()); // accepted: no second notice
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('changes nothing on cancel', async () => {
    render(pane());
    await click(button());
    await confirm('Cancel');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(bridge.setPrefs).not.toHaveBeenCalled();
  });

  it('turns off without asking', async () => {
    render(pane({ pasteMode: 'send', pasteStatus: 'ready' }));
    expect(button().getAttribute('aria-pressed')).toBe('true');
    await click(button());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(bridge.setPrefs.mock.calls).toEqual([[{ pasteMode: 'off' }]]);
  });

  it('keeps the old mode and says so when saving fails', async () => {
    bridge.setPrefs.mockRejectedValueOnce(new Error('x'));
    render(pane({ pasteMode: 'send', pasteStatus: 'ready' }));
    await click(button());
    expect(screen.getByRole('alert').textContent).toBe('Could not save the setting. Try again.');
    expect(button().title).toBe('Subtitles are sent to ChatGPT');
  });

  it.each([
    ['ready', 'Subtitles are sent to ChatGPT', ''],
    ['busy', 'Waiting for ChatGPT to finish', ''],
    ['draft', null, 'Text is waiting in the message box. Send or clear it.'],
    ['paused', null, 'Message box not found. Sending is paused.'],
    ['elsewhere', null, 'Works only on chatgpt.com'],
  ] as const)('%s', (pasteStatus, title, row) => {
    render(pane({ pasteMode: 'send', pasteStatus }));
    if (title) expect(button().title).toBe(title);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe(row);
    expect(status.className.includes('sr-only')).toBe(row === '');
    expect(button().className).toContain('ctl-glass-on');
    expect(screen.getByTestId('browser-box').contains(status)).toBe(false);
  });

  it('asks for subtitles when sending is on and they are off', () => {
    const view = render(pane({ pasteMode: 'send', pasteStatus: 'ready' }, false));
    expect(screen.getByRole('status').textContent).toBe('Turn on subtitles to send them');
    view.rerender(pane({}, false));
    expect(screen.queryByRole('status')).toBeNull();
    expect(button().className).not.toContain('ctl-glass-on');
  });
});

describe('subtitles to ChatGPT, Settings', () => {
  const field = () => screen.getByRole('switch', { name: 'Send subtitles to ChatGPT' });
  const own = () => screen.queryByRole('switch', { name: 'Send my own voice too' });

  it('uses the same notice, then offers your own voice', async () => {
    render(<ChatPasteSettings />);
    await act(async () => undefined);
    expect(own()).toBeNull();
    await click(field());
    await confirm('Turn on');
    expect(bridge.setPrefs.mock.calls).toEqual([
      [{ pasteMode: 'send', pasteNoticeAccepted: true }],
    ]);
    await click(own()!);
    expect(bridge.setPrefs).toHaveBeenLastCalledWith({ pasteMyVoice: true });
    expect(own()!.getAttribute('aria-checked')).toBe('true');
  });

  it('follows a change reported by the open browser, and stops listening when closed', async () => {
    const view = render(<ChatPasteSettings />);
    await act(async () => undefined);
    push({ pasteMode: 'send' });
    expect(field().getAttribute('aria-checked')).toBe('true');
    view.unmount();
    expect(listeners).toHaveLength(0);
  });

  it('is absent without the browser bridge', () => {
    Object.defineProperty(window, 'hostbridge', { configurable: true, value: {} });
    const view = render(<ChatPasteSettings />);
    expect(view.container.textContent).toBe('');
  });
});
