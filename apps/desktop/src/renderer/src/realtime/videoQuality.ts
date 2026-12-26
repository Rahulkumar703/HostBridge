import {
  CAMERA_PRESETS,
  SCREEN_PRESETS,
  SCREEN_QUALITIES,
  SCREEN_QUALITY_LABEL,
  type CameraQuality,
  type ScreenQuality,
  type VideoPreset,
  type ViewerQuality,
} from '@hostbridge/shared';
import { VideoQuality } from 'livekit-client';

/**
 * Pure helpers for video quality (ADR-0031): which capture and encoding a choice means, which
 * LiveKit layer a viewer choice asks for, and which quality a tile requests on its own. The shared
 * presets live in packages/shared; nothing here touches a room or the DOM.
 */

/**
 * Screen share choice on desktop. `standard` is what the app always did (1080p at 15 fps, about
 * 1.5 Mbps, light on the CPU); the three shared presets are the opt-in higher choices.
 */
export type ScreenChoice = 'standard' | ScreenQuality;
export const SCREEN_CHOICES: readonly ScreenChoice[] = ['standard', ...SCREEN_QUALITIES];
export const DEFAULT_SCREEN_CHOICE: ScreenChoice = 'standard';

export const SCREEN_CHOICE_LABEL: Record<ScreenChoice, string> = {
  standard: 'Standard · 15 fps (saves CPU)',
  ...SCREEN_QUALITY_LABEL,
};

export function parseScreenChoice(value: unknown): ScreenChoice {
  return SCREEN_CHOICES.includes(value as ScreenChoice)
    ? (value as ScreenChoice)
    : DEFAULT_SCREEN_CHOICE;
}

/** Today's screen share limits: kept as the default so nobody pays more CPU unless they ask. */
export const STANDARD_SCREEN: VideoPreset = {
  width: 1920,
  height: 1080,
  frameRate: 15,
  maxBitrate: 1_500_000,
};

export function screenPreset(choice: ScreenChoice): VideoPreset {
  return choice === 'standard' ? STANDARD_SCREEN : SCREEN_PRESETS[choice];
}

/** Capture size and rate for a camera choice; null for `auto` (the app's own default stays). */
export function cameraCapture(
  quality: CameraQuality,
): { width: number; height: number; frameRate: number } | null {
  if (quality === 'auto') return null;
  const { width, height, frameRate } = CAMERA_PRESETS[quality];
  return { width, height, frameRate };
}

/** Top publish encoding for a camera choice; null for `auto`. */
export function cameraEncoding(
  quality: CameraQuality,
): { maxBitrate: number; maxFramerate: number } | null {
  if (quality === 'auto') return null;
  const { maxBitrate, frameRate } = CAMERA_PRESETS[quality];
  return { maxBitrate, maxFramerate: frameRate };
}

export function screenCapture(choice: ScreenChoice): {
  width: number;
  height: number;
  frameRate: number;
} {
  const { width, height, frameRate } = screenPreset(choice);
  return { width, height, frameRate };
}

export function screenEncoding(choice: ScreenChoice): { maxBitrate: number; maxFramerate: number } {
  const { maxBitrate, frameRate } = screenPreset(choice);
  return { maxBitrate, maxFramerate: frameRate };
}

/**
 * The one lower simulcast layer of a screen share (half size, a quarter of the bitrate, at most
 * 15 fps), so a viewer who picks Low or sits on a small tile gets a cheap stream. LiveKit's
 * dynacast stops encoding it while nobody receives it.
 */
export function screenLowerLayer(choice: ScreenChoice): {
  width: number;
  height: number;
  maxBitrate: number;
  maxFramerate: number;
} {
  const preset = screenPreset(choice);
  return {
    width: Math.round(preset.width / 2),
    height: Math.round(preset.height / 2),
    maxBitrate: Math.round(preset.maxBitrate / 4),
    maxFramerate: Math.min(15, preset.frameRate),
  };
}

/**
 * The highest layer a viewer accepts. `auto` asks for no cap (high): with adaptive stream the SDK
 * still lowers it to the size of the tile, and the server lowers it when the network is weak.
 */
export function toVideoQuality(quality: ViewerQuality): VideoQuality {
  switch (quality) {
    case 'low':
      return VideoQuality.LOW;
    case 'medium':
      return VideoQuality.MEDIUM;
    default:
      return VideoQuality.HIGH;
  }
}

export type TileSource = 'camera' | 'screen';

/** Same keys as the full-window state in CallView: `cam:<id>` and `share:<id>`. */
export const tileKey = (source: TileSource, participantId: string): string =>
  `${source === 'camera' ? 'cam' : 'share'}:${participantId}`;

/** A tile's own choice wins over the global default. */
export function tileChoice(
  global: ViewerQuality,
  overrides: Readonly<Record<string, ViewerQuality>>,
  key: string,
): ViewerQuality {
  return overrides[key] ?? global;
}

export interface TileFacts {
  /** On screen and the window is shown. */
  visible: boolean;
  /** A small sidebar thumbnail. */
  compact: boolean;
  /** Filling the whole window: always gets the chosen quality. */
  maximized?: boolean;
}

/**
 * What a tile asks for. Tiles nobody can see, and small thumbnails, ask for the lowest layer; the
 * big, pinned or full-window tile gets what the viewer chose (`auto` stays adaptive).
 */
export function effectiveViewerQuality(choice: ViewerQuality, facts: TileFacts): ViewerQuality {
  if (!facts.visible) return 'low';
  if (facts.compact && !facts.maximized) return 'low';
  return choice;
}

/** "1280x720@30" (the fps part only when known); null while there is no picture yet. */
export function formatStats(width: number, height: number, fps?: number): string | null {
  if (!(width > 0) || !(height > 0)) return null;
  // A new or stopped track can report a rate that makes no sense (Infinity, 373).
  const rate = fps && fps >= 1 && fps <= 120 ? `@${Math.round(fps)}` : '';
  return `${Math.round(width)}x${Math.round(height)}${rate}`;
}
