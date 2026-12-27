// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CLOSED_BROWSER_STATE, type FloatBrowserApi } from '@hostbridge/shared';
import { FloatBrowser } from './FloatBrowser';

afterEach(cleanup);

async function setup() {
  let toggleLock = () => undefined as void;
  const state = {
    ...CLOSED_BROWSER_STATE,
    open: true,
    detached: true,
    url: 'https://a.example/',
    site: 'a.example',
  };
  const bridge: FloatBrowserApi = {
    getState: async () => state,
    onState: () => () => undefined,
    navigate: vi.fn(async () => true),
    command: vi.fn(async () => undefined),
    setBounds: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
    attach: vi.fn(async () => undefined),
    getIndicators: async () => ({
      mic: true,
      camera: false,
      sharing: false,
      hidden: true,
      plainPanels: true,
      clickThroughKey: 'Control+Alt+T',
    }),
    onIndicators: () => () => undefined,
    onToggleLock: (listener) => {
      toggleLock = listener;
      return () => undefined;
    },
  };
  await act(async () => void render(<FloatBrowser bridge={bridge} />));
  return { bridge, toggleLock: () => act(() => toggleLock()) };
}

it('says which website it is, and has the ways out', async () => {
  const { bridge } = await setup();
  expect(document.documentElement.dataset.glass).toBe('off'); // Plain panels, as in the main window
  // An icon only; its tooltip says where this is.
  expect(screen.getByTestId('website-host').textContent).toBe('');
  expect(screen.getByTestId('website-host').title).toBe('a.example');
  expect(screen.getByText('Clicks pass through · Ctrl + Alt + T to turn off')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Put back into HostBridge' }));
  expect(bridge.attach).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Close browser' }));
  expect(bridge.close).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Back to call view' })).toBeNull();
  // The same indicators as in the main window.
  expect(screen.getByLabelText('Microphone is on')).toBeTruthy();
  expect(screen.queryByLabelText('Camera is on')).toBeNull();
  expect(screen.getByLabelText('Hidden from screen share')).toBeTruthy();
});

it('locks without an address bar, by button or key, and Escape unlocks', async () => {
  const { toggleLock } = await setup();
  const bar = () => screen.getByTestId('browser-bar').hidden;
  fireEvent.click(screen.getByRole('button', { name: /^Lock/ }));
  expect(bar()).toBe(true);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(bar()).toBe(false);
  toggleLock();
  expect(bar()).toBe(true);
});
