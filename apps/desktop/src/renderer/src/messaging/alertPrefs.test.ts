// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getAlerts,
  normalizeAlerts,
  resetAlertsForTests,
  setAlerts,
  subscribeAlerts,
} from './alertPrefs';

afterEach(() => {
  resetAlertsForTests();
  vi.unstubAllGlobals();
});

describe('alert prefs (renderer)', () => {
  it('start with the popup on and the rest off', () => {
    expect(getAlerts()).toEqual({
      popup: true,
      notifications: false,
      hiddenCheck: false,
      sounds: false,
    });
    expect(normalizeAlerts(undefined)).toEqual(getAlerts());
  });

  it('keep a saved popup-off choice and turn the dependent switches off with it', async () => {
    const saved = { popup: false, notifications: true, hiddenCheck: true, sounds: false };
    vi.stubGlobal('hostbridge', { getAlertPrefs: vi.fn(async () => saved) });
    const listener = vi.fn();
    subscribeAlerts(listener);
    await vi.waitFor(() => expect(listener).toHaveBeenCalled());
    expect(getAlerts()).toEqual({
      popup: false,
      notifications: false,
      hiddenCheck: false,
      sounds: false,
    });
  });

  it('saves a change through the bridge', async () => {
    const setAlertPrefs = vi.fn(async (p: unknown) => p);
    vi.stubGlobal('hostbridge', { setAlertPrefs });
    setAlerts({ popup: false });
    expect(setAlertPrefs).toHaveBeenCalledWith({
      popup: false,
      notifications: false,
      hiddenCheck: false,
      sounds: false,
    });
  });
});
