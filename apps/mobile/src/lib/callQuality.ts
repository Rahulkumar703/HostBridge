// Pure quality logic: stored choices, capture options per preset, viewer quality mapping.
import {
  CAMERA_PRESETS,
  SCREEN_PRESETS,
  parseCameraQuality,
  parseScreenQuality,
  parseViewerQuality,
  type CameraQuality,
  type ScreenQuality,
  type VideoPreset,
  type ViewerQuality,
} from '@hostbridge/shared';

export interface CallPrefs {
  camera: CameraQuality;
  screen: ScreenQuality;
  viewer: ViewerQuality;
}

export const CALL_PREFS_KEY = 'call.quality';

export const DEFAULT_CALL_PREFS: CallPrefs = parseCallPrefs(null);

/** Tolerant parse of the stored JSON: anything unknown falls back to the shared defaults. */
export function parseCallPrefs(raw: string | null | undefined): CallPrefs {
  let data: unknown = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  const o = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  return {
    camera: parseCameraQuality(o.camera),
    screen: parseScreenQuality(o.screen),
    viewer: parseViewerQuality(o.viewer),
  };
}

export function serializeCallPrefs(p: CallPrefs): string {
  return JSON.stringify(p);
}

export interface CaptureSetting {
  resolution: { width: number; height: number; frameRate: number };
  encoding: { maxBitrate: number; maxFramerate: number };
}

function capture(p: VideoPreset): CaptureSetting {
  return {
    resolution: { width: p.width, height: p.height, frameRate: p.frameRate },
    encoding: { maxBitrate: p.maxBitrate, maxFramerate: p.frameRate },
  };
}

/** `auto` returns null: keep the SDK defaults. */
export function cameraCapture(q: CameraQuality): CaptureSetting | null {
  return q === 'auto' ? null : capture(CAMERA_PRESETS[q]);
}

export function screenCapture(q: ScreenQuality): CaptureSetting {
  return capture(SCREEN_PRESETS[q]);
}

/** Extra lower simulcast layers for a share so slow viewers can receive something. */
export function screenSimulcastLayers(q: ScreenQuality): VideoPreset[] {
  const main = SCREEN_PRESETS[q];
  const layers: VideoPreset[] = [{ width: 640, height: 360, frameRate: 15, maxBitrate: 400_000 }];
  if (main.height > 720) {
    layers.push({ width: 1280, height: 720, frameRate: 15, maxBitrate: 1_200_000 });
  }
  return layers;
}

/** Highest layer I accept. `auto` asks for the best and lets adaptive stream and the server trim it. */
export function viewerLevel(q: ViewerQuality): 'low' | 'medium' | 'high' {
  return q === 'auto' ? 'high' : q;
}

export function presetText(p: VideoPreset): string {
  return `${p.width}x${p.height}@${p.frameRate}`;
}
