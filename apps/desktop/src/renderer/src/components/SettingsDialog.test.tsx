// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsDialog, type SettingsOpenTab } from './SettingsDialog';
import { getAlerts, resetAlertsForTests } from '../messaging/alertPrefs';

afterEach(() => {
  cleanup();
  resetAlertsForTests();
});

function setup(initialTab: SettingsOpenTab = 'audio', extra: object = {}) {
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
          micEnabled: false,
          cameraEnabled: false,
          selectedDevices: {},
          videoResolution: '720p',
        } as never
      }
      inCall={false}
      user={null}
      info={null}
      owner={null}
      myRooms={null}
      keymap={{} as never}
      devices={
        { list: async () => ({ audioInputs: [], audioOutputs: [], videoInputs: [] }) } as never
      }
      initialTab={initialTab}
      onToggleMicrophone={() => undefined}
      onToggleCamera={() => undefined}
      onToggleContentProtection={() => undefined}
      onChangeOpacity={() => undefined}
      onToggleClickThrough={() => undefined}
      clickThroughRefused={false}
      clickThroughKey="Ctrl + Alt + T"
      onSignOut={() => undefined}
      onClose={onClose}
    />,
  );
  return { onClose };
}

describe('SettingsDialog', () => {
  it('puts Close after the tabs and the page in tab order, and still closes', async () => {
    const { onClose } = setup();
    await act(async () => undefined);
    const selected = screen.getByRole('tab', { selected: true });
    const panel = screen.getByRole('tabpanel');
    const close = screen.getByRole('button', { name: 'Close' });
    expect(selected.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const focusable = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"] button:not([tabindex="-1"])'),
    );
    expect(focusable.at(-1)).toBe(close);
    expect(focusable[0]).toBe(selected);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalled();
  });

  it('marks the tab strip as a scrolling strip for the edge fade', () => {
    setup();
    expect(screen.getByRole('tablist', { name: 'Settings pages' }).className).toContain(
      'scroll-fade',
    );
  });

  it('keeps the disabled updates card compact: text only, no empty button row', async () => {
    setup('about');
    const note = await screen.findByText('Updates are off in this run.');
    const card = note.closest('[data-update-card]') as HTMLElement;
    expect(card.querySelector('button')).toBeNull();
    expect(card.children).toHaveLength(1);
  });

  it('shows the auto copy and save history switches on the Subtitles page', async () => {
    setup('subtitles', {
      subtitles: {
        onModelInfo: () => () => undefined,
        listModels: async () => ({ selected: 'parakeet-110m', models: [] }),
      },
      history: {
        getSubtitlePrefs: async () => ({
          autoCopyLines: false,
          scrollToLatest: false,
          subtitleOthers: true,
          subtitleMyVoice: false,
          subtitleMySound: false,
          saveHistory: false,
          historyNoticeAccepted: false,
        }),
        setSubtitlePrefs: async () => undefined,
        deleteAll: async () => undefined,
      },
    });
    expect(await screen.findByRole('switch', { name: 'Auto copy finished lines' })).toBeTruthy();
    expect(
      screen.getByRole('switch', { name: 'Save subtitle and answer history on this PC' }),
    ).toBeTruthy();
  });

  describe('Alerts (opt-in, ADR-0029)', () => {
    const sw = (name: string) => screen.getByRole('switch', { name });

    it('starts with all three switches off, and the two dependent ones unavailable', async () => {
      setup('window');
      await act(async () => undefined);
      for (const name of [
        'Incoming call popup',
        'Desktop notifications',
        'Check for calls while hidden',
      ]) {
        expect(sw(name).getAttribute('aria-checked')).toBe('false');
      }
      expect((sw('Desktop notifications') as HTMLButtonElement).disabled).toBe(true);
      expect((sw('Check for calls while hidden') as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getAllByText('Turn on Incoming call popup first.')).toHaveLength(2);
    });

    it('turns on at once, saves through the bridge, and the hidden check hint warns about cost', async () => {
      const set = vi.fn(async (prefs: object) => prefs);
      setup('window', {
        getAlertPrefs: vi.fn(async () => ({
          popup: false,
          notifications: false,
          hiddenCheck: false,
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
      });
      // Turning the popup off turns the dependents off with it, at once.
      fireEvent.click(sw('Incoming call popup'));
      expect(getAlerts()).toEqual({ popup: false, notifications: false, hiddenCheck: false });
    });
  });
});
