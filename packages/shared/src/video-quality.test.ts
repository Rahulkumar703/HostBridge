import { describe, expect, it } from 'vitest';
import {
  CAMERA_PRESETS,
  DEFAULT_CAMERA_QUALITY,
  DEFAULT_SCREEN_QUALITY,
  DEFAULT_VIEWER_QUALITY,
  SCREEN_PRESETS,
  parseCameraQuality,
  parseScreenQuality,
  parseViewerQuality,
} from './video-quality';

describe('video quality', () => {
  it('parses known values and falls back for unknown ones', () => {
    expect(parseCameraQuality('high')).toBe('high');
    expect(parseCameraQuality('4k')).toBe(DEFAULT_CAMERA_QUALITY);
    expect(parseScreenQuality('p1080f60')).toBe('p1080f60');
    expect(parseScreenQuality(undefined)).toBe(DEFAULT_SCREEN_QUALITY);
    expect(parseViewerQuality('low')).toBe('low');
    expect(parseViewerQuality(3)).toBe(DEFAULT_VIEWER_QUALITY);
  });
  it('presets are ordered by size and bitrate', () => {
    expect(CAMERA_PRESETS.low.maxBitrate).toBeLessThan(CAMERA_PRESETS.medium.maxBitrate);
    expect(CAMERA_PRESETS.medium.height).toBeLessThan(CAMERA_PRESETS.high.height);
    expect(SCREEN_PRESETS.p720.maxBitrate).toBeLessThan(SCREEN_PRESETS.p1080.maxBitrate);
    expect(SCREEN_PRESETS.p1080f60.frameRate).toBe(60);
  });
});
