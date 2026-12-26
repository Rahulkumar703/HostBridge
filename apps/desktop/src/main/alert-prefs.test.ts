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
  it('default to popup on, the rest off, also for anything invalid', () => {
    expect(DEFAULT_ALERT_PREFS).toEqual({
      popup: true,
      notifications: false,
      hiddenCheck: false,
      sounds: false,
    });
    for (const bad of [undefined, null, 'x', 1, [], { popup: 'true' }, { popup: 1 }]) {
      expect(parseAlertPrefs(bad)).toEqual(DEFAULT_ALERT_PREFS);
    }
  });

  it('turns the dependent switches off when the popup switch is off', () => {
    expect(
      parseAlertPrefs({ popup: false, notifications: true, hiddenCheck: true, sounds: false }),
    ).toEqual({
      popup: false,
      notifications: false,
      hiddenCheck: false,
      sounds: false,
    });
    expect(
      parseAlertPrefs({ popup: true, notifications: true, hiddenCheck: false, sounds: false }),
    ).toEqual({
      popup: true,
      notifications: true,
      hiddenCheck: false,
      sounds: false,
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
    service.set({ popup: false, notifications: true, hiddenCheck: false, sounds: false });
    expect(service.notificationsAllowed()).toBe(false);
    service.set({ popup: true, notifications: true, hiddenCheck: false, sounds: false });
    expect(service.notificationsAllowed()).toBe(true);
    service.set({ popup: false, notifications: true, hiddenCheck: false, sounds: false });
    expect(service.notificationsAllowed()).toBe(false);
    expect(persist).toHaveBeenCalledTimes(3);
  });

  it('keeps a saved popup-off choice off after a restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hb-alerts-'));
    try {
      const file = join(dir, 'window-settings.json');
      await saveAlertPrefs(file, {
        popup: false,
        notifications: false,
        hiddenCheck: false,
        sounds: false,
      });
      expect((await loadAlertPrefs(file)).popup).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('is stored in the settings file; a missing file means the defaults', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'hb-alerts-'));
    try {
      const file = join(dir, 'window-settings.json');
      expect(await loadAlertPrefs(file)).toEqual(DEFAULT_ALERT_PREFS);
      await saveAlertPrefs(file, {
        popup: true,
        notifications: true,
        hiddenCheck: false,
        sounds: false,
      });
      expect(await loadAlertPrefs(file)).toEqual({
        popup: true,
        notifications: true,
        hiddenCheck: false,
        sounds: false,
      });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
