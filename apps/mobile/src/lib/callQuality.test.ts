import { CAMERA_PRESETS, SCREEN_PRESETS } from '@hostbridge/shared';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CALL_PREFS,
  cameraCapture,
  parseCallPrefs,
  presetText,
  screenCapture,
  screenSimulcastLayers,
  serializeCallPrefs,
  viewerLevel,
} from './callQuality';

describe('call quality', () => {
  it('falls back to defaults for missing or broken storage', () => {
    expect(parseCallPrefs(null)).toEqual(DEFAULT_CALL_PREFS);
    expect(parseCallPrefs('{nope')).toEqual(DEFAULT_CALL_PREFS);
    expect(parseCallPrefs('{"camera":"ultra","screen":5}')).toEqual(DEFAULT_CALL_PREFS);
    expect(DEFAULT_CALL_PREFS).toEqual({ camera: 'auto', screen: 'p1080', viewer: 'auto' });
  });
  it('round-trips valid choices', () => {
    const p = { camera: 'low', screen: 'p1080f60', viewer: 'high' } as const;
    expect(parseCallPrefs(serializeCallPrefs(p))).toEqual(p);
  });
  it('maps presets to capture settings, auto keeps defaults', () => {
    expect(cameraCapture('auto')).toBeNull();
    expect(cameraCapture('high')).toEqual({
      resolution: { width: 1280, height: 720, frameRate: 30 },
      encoding: { maxBitrate: CAMERA_PRESETS.high.maxBitrate, maxFramerate: 30 },
    });
    expect(screenCapture('p1080f60').resolution.frameRate).toBe(60);
    expect(screenCapture('p720').encoding.maxBitrate).toBe(SCREEN_PRESETS.p720.maxBitrate);
  });
  it('adds lower simulcast layers below the main share', () => {
    expect(screenSimulcastLayers('p720')).toHaveLength(1);
    expect(screenSimulcastLayers('p1080')).toHaveLength(2);
    for (const l of screenSimulcastLayers('p1080')) expect(l.height).toBeLessThan(1080);
  });
  it('maps viewer quality (auto asks for the best layer)', () => {
    expect(viewerLevel('auto')).toBe('high');
    expect(viewerLevel('low')).toBe('low');
    expect(presetText(SCREEN_PRESETS.p1080)).toBe('1920x1080@30');
  });
});
