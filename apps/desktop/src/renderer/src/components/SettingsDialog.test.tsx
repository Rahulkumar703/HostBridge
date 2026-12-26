// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SUBTITLE_PREFS } from '@hostbridge/shared';
import { SettingsDialog, type SettingsTarget } from './SettingsDialog';
import { getAlerts, resetAlertsForTests } from '../messaging/alertPrefs';

afterEach(() => {
  cleanup();
  resetAlertsForTests();
});

function setup(initialPage: SettingsTarget = 'home', extra: object = {}, props: object = {}) {
  const onClose = vi.fn();
  Object.defineProperty(window, 'hostbridge', {
    configurable: true,
    value: {
      getAlwaysOnTop: vi.fn(async () => true),
      ...extra,
      updates: {
        getStatus: vi.fn(async () => ({ state: 'disabled' })),
        onStatus: vi.fn(() => () => undefined),
      },
    },
  });
  render(
    <SettingsDialog
      state={
        {
          selectedDevices: {},
        } as never
      }
      inCall={false}
      user={null}
      dm={null}
      info={null}
      updateReady={false}
      myRooms={null}
      keymap={{} as never}
      devices={
        { list: async () => ({ audioInputs: [], audioOutputs: [], videoInputs: [] }) } as never
      }
      initialPage={initialPage}
      windowOptions={{
        onToggleContentProtection: () => undefined,
        onChangeOpacity: () => undefined,
        onToggleClickThrough: () => undefined,
        clickThroughRefused: false,
        clickThroughKey: 'Ctrl + Alt + T',
      }}
      onSignOut={() => undefined}
      onClose={onClose}
      {...props}
    />,
  );
  return { onClose };
}

describe('SettingsDialog', () => {
  it('opens on tiles; a tile opens its page, Back returns to that tile, Close closes', async () => {
    const { onClose } = setup();
    await act(async () => undefined);
    expect(screen.getByRole('heading', { name: 'Settings' })).toBeTruthy();
    const tiles = screen.getByRole('list', { name: 'Settings pages' });
    fireEvent.click(within(tiles).getByRole('button', { name: /^Window & privacy/ }));
    await act(async () => undefined);
    expect(screen.getByRole('heading', { name: 'Window & privacy' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Hide from screen share' })).toBeTruthy();
    const back = screen.getByRole('button', { name: 'Back to all settings' });
    expect(document.activeElement).toBe(back);
    fireEvent.click(back);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Window & privacy/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('shows no tile for what a guest without the browser cannot use', () => {
    setup();
    for (const name of [/^My rooms/, /^ChatGPT & browser/, /your account/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByRole('button', { name: /^Sound & video/ })).toBeTruthy();
  });

  it('shows the account at the top for a signed-in person, and an update on its tile', async () => {
    const onSignOut = vi.fn();
    setup(
      'home',
      {},
      {
        user: { displayName: 'Olly', email: 'olly@example.test' },
        updateReady: true,
        onSignOut,
      },
    );
    expect(
      screen.getByRole('button', { name: /^About & updates.*An update is ready/ }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Olly.*your account/ }));
    expect(screen.getByText('olly@example.test')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });

  it('keeps the disabled updates card compact: text only, no empty button row', async () => {
    setup('about');
    const note = await screen.findByText('Updates are off in this run.');
    const card = note.closest('[data-update-card]') as HTMLElement;
    expect(card.querySelector('button')).toBeNull();
    expect(card.children).toHaveLength(1);
  });

  it('has whose voice, the speech engine, and copy and save on one Subtitles page', async () => {
    setup('subtitles', {
      subtitles: {
        onModelInfo: () => () => undefined,
        listModels: async () => ({ selected: 'parakeet-110m', models: [] }),
        onCloudState: () => () => undefined,
        getCloudState: async () => ({ engine: 'local', encryptionAvailable: true, keys: [] }),
      },
      history: {
        getSubtitlePrefs: async () => DEFAULT_SUBTITLE_PREFS,
        setSubtitlePrefs: async (prefs: object) => prefs,
        deleteAll: async () => undefined,
      },
    });
    for (const name of [
      'Other people',
      'My own voice',
      'My computer sound',
      'Auto copy finished lines',
      'Save subtitles on this PC',
    ]) {
      expect(await screen.findByRole('switch', { name })).toBeTruthy();
    }
    expect(await screen.findByRole('radio', { name: /On this PC/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Cloud \(AssemblyAI\)/ })).toBeTruthy();
  });

  describe('ChatGPT & browser (ADR-0033)', () => {
    it('saves "Keep browser loaded" and clears data only after asking', async () => {
      const browser = {
        getPrefs: vi.fn(async () => ({ keepLoaded: false })),
        onState: () => () => undefined,
        setPrefs: vi.fn(async (prefs: object) => prefs),
        clearData: vi.fn(async () => undefined),
      };
      setup('browser', { browser });
      await act(async () => undefined);
      const keep = screen.getByRole('switch', { name: 'Keep browser loaded' });
      expect(keep.getAttribute('aria-checked')).toBe('false');
      await act(async () => {
        fireEvent.click(keep);
      });
      expect(browser.setPrefs).toHaveBeenCalledWith({ keepLoaded: true });
      expect(keep.getAttribute('aria-checked')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: 'Clear browser data' }));
      expect(screen.getByRole('alertdialog', { name: 'Clear browser data?' })).toBeTruthy();
      expect(browser.clearData).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
      });
      expect(browser.clearData).toHaveBeenCalledTimes(1);
      expect(screen.getByText('Browser data cleared.')).toBeTruthy();
    });
  });

  describe('Call alerts (opt-in, ADR-0029)', () => {
    const sw = (name: string) => screen.getByRole('switch', { name });

    it('starts with the popup on and notifications and hidden check off', async () => {
      setup('alerts');
      await act(async () => undefined);
      expect(sw('Incoming call popup').getAttribute('aria-checked')).toBe('true');
      for (const name of ['Desktop notifications', 'Check for calls while hidden']) {
        expect(sw(name).getAttribute('aria-checked')).toBe('false');
        expect((sw(name) as HTMLButtonElement).disabled).toBe(false);
      }
    });

    it('turns on at once, saves through the bridge, and the hidden check hint warns about cost', async () => {
      const set = vi.fn(async (prefs: object) => prefs);
      setup('alerts', {
        getAlertPrefs: vi.fn(async () => ({
          popup: false,
          notifications: false,
          hiddenCheck: false,
          sounds: false,
        })),
        setAlertPrefs: set,
      });
      await act(async () => undefined);
      fireEvent.click(sw('Incoming call popup'));
      expect(getAlerts().popup).toBe(true);
      expect((sw('Check for calls while hidden') as HTMLButtonElement).disabled).toBe(false);
      expect(
        screen.getByText('Uses a little network and CPU while the window is hidden.'),
      ).toBeTruthy();
      fireEvent.click(sw('Check for calls while hidden'));
      await act(async () => undefined);
      expect(set).toHaveBeenLastCalledWith({
        popup: true,
        notifications: false,
        hiddenCheck: true,
        sounds: false,
      });
      // Turning the popup off turns the dependents off with it, at once.
      fireEvent.click(sw('Incoming call popup'));
      expect(getAlerts()).toEqual({
        popup: false,
        notifications: false,
        hiddenCheck: false,
        sounds: false,
      });
    });
  });
});
