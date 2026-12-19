import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ALERT_PREFS,
  alertPrefsPayload,
  createAlertPrefsService,
  parseAlertPrefs,
} from './alert-prefs';
import { loadAlertPrefs, saveAlertPrefs } from './window-settings-store';

describe('alert prefs', () => {
  it('are all off by default and for anything invalid', () => {
    expect(DEFAULT_ALERT_PREFS).toEqual({ popup: false, notifications: false, hiddenCheck: false });
    for (const bad of [undefined, null, 'x', 1, [], { popup: 'true' }, { popup: 1 }]) {
      expect(parseAlertPrefs(bad)).toEqual(DEFAULT_ALERT_PREFS);
    }
  });

  it('turns the dependent switches off when the popup switch is off', () => {
    expect(parseAlertPrefs({ popup: false, notifications: true, hiddenCheck: true })).toEqual(
      DEFAULT_ALERT_PREFS,
    );
    expect(parseAlertPrefs({ popup: true, notifications: true, hiddenCheck: false })).toEqual({
      popup: true,
      notifications: true,
      hiddenCheck: false,
    });
  });

  it('refuses a payload that is not an object', () => {
    expect(() => alertPrefsPayload.parse('on')).toThrow();
    expect(() => alertPrefsPayload.parse(null)).toThrow();
  });

  it('allows notifications only while popup and notifications are both on, and saves changes', () => {
    const persist = vi.fn();
    const service = createAlertPrefsService(DEFAULT_ALERT_PREFS, persist);
    expect(service.notificationsAllowed()).toBe(false);
    service.set({ popup: false, notifications: true, hiddenCheck: false });
    expect(service.notificationsAllowed()).toBe(false);
    service.set({ popup: true, notifications: true, hiddenCheck: false });
    expect(service.notificationsAllowed()).toBe(true);
    service.set({ popup: false, notifications: true, hiddenCheck: false });
    expect(service.notificationsAllowed()).toBe(false);
    expect(persist).toHaveBeenCalledTimes(3);
  });

  it('is stored in the settings file; a missing file means all off', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hb-alerts-'));
    try {
      const file = join(dir, 'window-settings.json');
      expect(await loadAlertPrefs(file)).toEqual(DEFAULT_ALERT_PREFS);
      await saveAlertPrefs(file, { popup: true, notifications: true, hiddenCheck: false });
      expect(await loadAlertPrefs(file)).toEqual({
        popup: true,
        notifications: true,
        hiddenCheck: false,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
