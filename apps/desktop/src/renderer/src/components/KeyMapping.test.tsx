// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_KEY_ENABLED, DEFAULT_KEYMAP, KEYMAP_ACTIONS } from '@hostbridge/shared';
import { KeyMapping } from './KeyMapping';

afterEach(cleanup);

function setup(ok: boolean) {
  const setEnabled = vi.fn(async () => ({ ok }));
  const onEnabledChanged = vi.fn();
  render(
    <KeyMapping
      keymap={{ ...DEFAULT_KEYMAP }}
      set={vi.fn()}
      onChanged={vi.fn()}
      enabled={{ ...DEFAULT_KEY_ENABLED }}
      setEnabled={setEnabled}
      onEnabledChanged={onEnabledChanged}
    />,
  );
  return { setEnabled, onEnabledChanged };
}

describe('KeyMapping groups', () => {
  it('lists the call keys first, then the browser and window keys, in titled groups', () => {
    setup(true);
    const names = (group: string) =>
      within(screen.getByRole('region', { name: group }))
        .getAllByRole('switch')
        .map((item) => item.getAttribute('aria-label'));
    expect(names('In a call')).toEqual([
      'Microphone on or off',
      'Camera on or off',
      'Subtitles on or off',
      'Lock or unlock the view',
    ]);
    const browser = names('Browser (works from any app)');
    expect(browser).toEqual([
      'Scroll up in the browser',
      'Scroll down in the browser',
      'Send a screenshot to ChatGPT',
    ]);
    const window = names('Window (works from any app)');
    expect(window[0]).toBe('Hide or show the window');
    expect(names('In a call').length + browser.length + window.length).toBe(KEYMAP_ACTIONS.length);
  });
});

describe('KeyMapping switches', () => {
  it('shows the capture key as Off and turns it on', async () => {
    const { setEnabled, onEnabledChanged } = setup(true);
    const sw = screen.getByRole('switch', { name: 'Show or hide this window in screen share' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    expect(sw.textContent).toBe('Off');
    fireEvent.click(sw);
    expect(setEnabled).toHaveBeenCalledWith('toggleCaptureVisibility', true);
    await waitFor(() => expect(onEnabledChanged).toHaveBeenCalled());
  });

  it('explains when another app uses the key', async () => {
    setup(false);
    fireEvent.click(
      screen.getByRole('switch', { name: 'Show or hide this window in screen share' }),
    );
    expect((await screen.findByRole('alert')).textContent).toContain(
      'That key is used by another app. Pick a different key, then turn it on.',
    );
  });
});
