// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from 'vitest';
import { CAMERA_PRESETS, SCREEN_PRESETS } from '@hostbridge/shared';
import { VideoQuality } from 'livekit-client';
import {
  cameraCapture,
  cameraEncoding,
  effectiveViewerQuality,
  formatStats,
  parseScreenChoice,
  screenCapture,
  screenEncoding,
  screenLowerLayer,
  tileChoice,
  tileKey,
  toVideoQuality,
} from './videoQuality';
import {
  DEFAULT_VIDEO_QUALITY_PREFS,
  VIDEO_QUALITY_KEY,
  getVideoQualityPrefs,
  normalizePrefs,
  resetVideoQualityPrefsForTests,
  setVideoQualityPrefs,
} from './videoQualityPrefs';
import { STATS_INTERVAL_MS, statsClockRunning, subscribeStatsClock } from './statsClock';
import { vi } from 'vitest';

describe('publisher mapping', () => {
  it('auto keeps the current capture (no override)', () => {
    expect(cameraCapture('auto')).toBeNull();
    expect(cameraEncoding('auto')).toBeNull();
  });
  it('maps camera presets to constraints and encoding', () => {
    expect(cameraCapture('low')).toEqual({ width: 320, height: 180, frameRate: 15 });
    expect(cameraEncoding('high')).toEqual({
      maxBitrate: CAMERA_PRESETS.high.maxBitrate,
      maxFramerate: 30,
    });
  });
  it('standard screen share is today (1080p15, 1.5 Mbps), presets are opt-in', () => {
    expect(screenCapture('standard')).toEqual({ width: 1920, height: 1080, frameRate: 15 });
    expect(screenEncoding('standard')).toEqual({ maxBitrate: 1_500_000, maxFramerate: 15 });
    expect(screenCapture('p1080f60').frameRate).toBe(60);
    expect(screenEncoding('p720').maxBitrate).toBe(SCREEN_PRESETS.p720.maxBitrate);
  });
  it('the lower screen layer is half size, a quarter of the bitrate, at most 15 fps', () => {
    expect(screenLowerLayer('p1080f60')).toEqual({
      width: 960,
      height: 540,
      maxBitrate: 1_500_000,
      maxFramerate: 15,
    });
  });
  it('unknown saved screen values fall back to standard', () => {
    expect(parseScreenChoice('p4k')).toBe('standard');
    expect(parseScreenChoice('p720')).toBe('p720');
  });
});

describe('viewer mapping and tile rules', () => {
  it('maps to LiveKit layers; auto means no cap', () => {
    expect(toVideoQuality('low')).toBe(VideoQuality.LOW);
    expect(toVideoQuality('medium')).toBe(VideoQuality.MEDIUM);
    expect(toVideoQuality('high')).toBe(VideoQuality.HIGH);
    expect(toVideoQuality('auto')).toBe(VideoQuality.HIGH);
  });
  it('a tile choice beats the global one', () => {
    const key = tileKey('screen', 'p1');
    expect(key).toBe('share:p1');
    expect(tileKey('camera', 'p1')).toBe('cam:p1');
    expect(tileChoice('low', { [key]: 'high' }, key)).toBe('high');
    expect(tileChoice('low', {}, key)).toBe('low');
  });
  it('hidden and small tiles ask for low; large and full-window tiles get the choice', () => {
    const big = { visible: true, compact: false };
    expect(effectiveViewerQuality('high', big)).toBe('high');
    expect(effectiveViewerQuality('auto', big)).toBe('auto');
    expect(effectiveViewerQuality('high', { ...big, visible: false })).toBe('low');
    expect(effectiveViewerQuality('high', { ...big, compact: true })).toBe('low');
    expect(effectiveViewerQuality('high', { ...big, compact: true, maximized: true })).toBe('high');
  });
  it('formats stats, with fps only when known', () => {
    expect(formatStats(1280, 720, 29.97)).toBe('1280x720@30');
    expect(formatStats(1280, 720)).toBe('1280x720');
    expect(formatStats(1280, 720, Infinity)).toBe('1280x720');
    expect(formatStats(1280, 720, 373)).toBe('1280x720');
    expect(formatStats(0, 0, 30)).toBeNull();
  });
});

describe('saved defaults', () => {
  beforeEach(() => {
    localStorage.clear();
    resetVideoQualityPrefsForTests();
  });
  it('start as auto camera and standard screen share', () => {
    expect(getVideoQualityPrefs()).toEqual(DEFAULT_VIDEO_QUALITY_PREFS);
    expect(DEFAULT_VIDEO_QUALITY_PREFS).toEqual({ camera: 'auto', screen: 'standard' });
  });
  it('persist and survive a reload; damaged values fall back', () => {
    setVideoQualityPrefs({ camera: 'low', screen: 'p1080' });
    expect(JSON.parse(localStorage.getItem(VIDEO_QUALITY_KEY) ?? '{}')).toEqual({
      camera: 'low',
      screen: 'p1080',
    });
    resetVideoQualityPrefsForTests();
    expect(getVideoQualityPrefs()).toEqual({ camera: 'low', screen: 'p1080' });
    expect(normalizePrefs({ camera: 'ultra', screen: 5 })).toEqual(DEFAULT_VIDEO_QUALITY_PREFS);
    localStorage.setItem(VIDEO_QUALITY_KEY, '{nope');
    resetVideoQualityPrefsForTests();
    expect(getVideoQualityPrefs()).toEqual(DEFAULT_VIDEO_QUALITY_PREFS);
  });
});

describe('stats clock', () => {
  it('runs one timer only while someone listens', () => {
    vi.useFakeTimers();
    const a = vi.fn();
    const b = vi.fn();
    const offA = subscribeStatsClock(a);
    const offB = subscribeStatsClock(b);
    vi.advanceTimersByTime(STATS_INTERVAL_MS);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    expect(statsClockRunning()).toBe(true);
    offB();
    expect(statsClockRunning()).toBe(false);
    vi.useRealTimers();
  });
});
