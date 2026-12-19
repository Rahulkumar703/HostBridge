/**
 * Video quality presets shared by desktop and mobile (pure data, no SDK imports).
 * Publisher side: what resolution and frame rate I send (camera and screen share).
 * Viewer side: which simulcast layer I want to receive for someone else's video.
 */

export type CameraQuality = 'auto' | 'low' | 'medium' | 'high';
export type ScreenQuality = 'p720' | 'p1080' | 'p1080f60';
/** `auto` lets the SFU adapt; the rest pin one simulcast layer. */
export type ViewerQuality = 'auto' | 'low' | 'medium' | 'high';

export interface VideoPreset {
  width: number;
  height: number;
  frameRate: number;
  /** Target bitrate in bits per second. */
  maxBitrate: number;
}

export const CAMERA_QUALITIES: readonly CameraQuality[] = ['auto', 'low', 'medium', 'high'];
export const SCREEN_QUALITIES: readonly ScreenQuality[] = ['p720', 'p1080', 'p1080f60'];
export const VIEWER_QUALITIES: readonly ViewerQuality[] = ['auto', 'low', 'medium', 'high'];

export const DEFAULT_CAMERA_QUALITY: CameraQuality = 'auto';
export const DEFAULT_SCREEN_QUALITY: ScreenQuality = 'p1080';
export const DEFAULT_VIEWER_QUALITY: ViewerQuality = 'auto';

/** `auto` has no fixed preset: the app keeps its current default capture settings. */
export const CAMERA_PRESETS: Record<Exclude<CameraQuality, 'auto'>, VideoPreset> = {
  low: { width: 320, height: 180, frameRate: 15, maxBitrate: 200_000 },
  medium: { width: 640, height: 360, frameRate: 24, maxBitrate: 600_000 },
  high: { width: 1280, height: 720, frameRate: 30, maxBitrate: 1_500_000 },
};

export const SCREEN_PRESETS: Record<ScreenQuality, VideoPreset> = {
  p720: { width: 1280, height: 720, frameRate: 30, maxBitrate: 2_000_000 },
  p1080: { width: 1920, height: 1080, frameRate: 30, maxBitrate: 4_000_000 },
  p1080f60: { width: 1920, height: 1080, frameRate: 60, maxBitrate: 6_000_000 },
};

export const CAMERA_QUALITY_LABEL: Record<CameraQuality, string> = {
  auto: 'Auto',
  low: 'Low (180p)',
  medium: 'Medium (360p)',
  high: 'High (720p)',
};

export const SCREEN_QUALITY_LABEL: Record<ScreenQuality, string> = {
  p720: '720p · 30 fps',
  p1080: '1080p · 30 fps',
  p1080f60: '1080p · 60 fps',
};

export const VIEWER_QUALITY_LABEL: Record<ViewerQuality, string> = {
  auto: 'Auto',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

/** Parses a stored value, falling back to the default for anything unknown. */
export function parseCameraQuality(value: unknown): CameraQuality {
  return CAMERA_QUALITIES.includes(value as CameraQuality)
    ? (value as CameraQuality)
    : DEFAULT_CAMERA_QUALITY;
}
export function parseScreenQuality(value: unknown): ScreenQuality {
  return SCREEN_QUALITIES.includes(value as ScreenQuality)
    ? (value as ScreenQuality)
    : DEFAULT_SCREEN_QUALITY;
}
export function parseViewerQuality(value: unknown): ViewerQuality {
  return VIEWER_QUALITIES.includes(value as ViewerQuality)
    ? (value as ViewerQuality)
    : DEFAULT_VIEWER_QUALITY;
}
