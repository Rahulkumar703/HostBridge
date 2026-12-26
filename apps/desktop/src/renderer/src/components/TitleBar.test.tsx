// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { HostBridgeApi, WindowState } from '@hostbridge/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TitleBar } from './TitleBar';

let pushState: (state: WindowState) => void = () => undefined;
const unsubscribe = vi.fn();
const controlWindow = vi.fn<(action: string) => Promise<void>>(async () => undefined);

function setBridge(state: WindowState = { maximized: false, captureHidden: true }) {
  const api = {
    controlWindow,
    getWindowState: async () => state,
    onWindowState: (listener: (s: WindowState) => void) => {
      pushState = listener;
      return unsubscribe;
    },
  } as unknown as HostBridgeApi;
  Object.defineProperty(window, 'hostbridge', { value: api, configurable: true });
}

async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

beforeEach(() => {
  controlWindow.mockClear();
  unsubscribe.mockClear();
});
afterEach(() => cleanup());

describe('title bar', () => {
  it('shows the app name and an icon', () => {
    setBridge();
    render(<TitleBar />);
    expect(screen.getByText('HostBridge')).toBeTruthy();
    expect(document.querySelector('img')).toBeTruthy();
  });

  it('asks main to minimize, maximize and close', async () => {
    setBridge();
    render(<TitleBar />);
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Minimize window' }));
    fireEvent.click(screen.getByRole('button', { name: 'Maximize window' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close window' }));
    expect(controlWindow.mock.calls.map((c) => c[0])).toEqual([
      'minimize',
      'toggleMaximize',
      'close',
    ]);
  });

  it('offers Restore while maximized and follows changes from main', async () => {
    setBridge({ maximized: true, captureHidden: true });
    render(<TitleBar />);
    await settle();
    expect(screen.getByRole('button', { name: 'Restore window' })).toBeTruthy();
    act(() => pushState({ maximized: false, captureHidden: true }));
    expect(screen.getByRole('button', { name: 'Maximize window' })).toBeTruthy();
  });

  it('shows that clicks pass through, with the key that turns it off', () => {
    setBridge();
    const { rerender } = render(<TitleBar />);
    expect(screen.queryByText(/Clicks pass through/)).toBeNull();
    rerender(<TitleBar clickThroughKey="Ctrl + Alt + T" />);
    expect(screen.getByText(/Clicks pass through · Ctrl \+ Alt \+ T to turn off/)).toBeTruthy();
  });

  it('stops listening when it goes away', () => {
    setBridge();
    render(<TitleBar />).unmount();
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it('names the open website, and shows when subtitles go to ChatGPT', () => {
    const { rerender } = render(<TitleBar />);
    expect(screen.queryByTestId('website-host')).toBeNull();
    rerender(<TitleBar site="chatgpt.com" sendingToChat />);
    expect(screen.getByTestId('website-host').textContent).toBe('chatgpt.com');
    expect(screen.getByRole('img', { name: 'Subtitles are sent to ChatGPT' })).toBeTruthy();
    rerender(<TitleBar site="a.example" />);
    expect(screen.queryByRole('img', { name: 'Subtitles are sent to ChatGPT' })).toBeNull();
  });
});
