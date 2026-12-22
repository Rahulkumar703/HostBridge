/** Same tokens as the desktop app (apps/desktop/src/renderer/src/index.css): dark, gold, glass. */
export const colors = {
  bg: '#0b0b0d',
  surface: '#151518',
  surface2: '#1d1d22',
  line: '#2a2a31',
  fg: '#f5f1e8',
  muted: '#9a9aa5',
  accent: '#e8c987',
  accentDeep: '#c79a4a',
  accentInk: '#1a1307',
  danger: '#ff5a52',
  warn: '#ffb020',
  ok: '#5fd39a',
  glass: 'rgba(34,34,42,0.55)',
  glassStrong: 'rgba(26,26,33,0.78)',
  glassBorder: 'rgba(255,255,255,0.10)',
  glassHighlight: 'rgba(255,255,255,0.14)',
  /** Quiet control fill inside glass (Mornye controlFill, dark 10%) and its divider (14%). */
  controlFill: 'rgba(255,255,255,0.10)',
  divider: 'rgba(255,255,255,0.14)',
  // Sender name colours (same cool palette as the desktop subtitles).
  names: ['#7fd6e8', '#a9b8ff', '#c9a6ff', '#f0a6e0', '#8fe3b8', '#c4e57a', '#8ec5ff', '#7fe0d0'],
} as const;

export const radius = {
  card: 20,
  field: 14,
  tile: 20,
  pill: 999,
  bar: 28,
  sheet: 32,
  bubble: 18,
} as const;

/** Spacing scale (Mornye gaps 4/8/12/16/24) and the one screen gutter every chat piece shares. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, gutter: 12 } as const;

/** Type scale (iOS-like, Mornye): title 28/22/20, body 15-16, caption 13, micro 11. */
export const type = { title: 26, header: 18, body: 16, small: 14, caption: 12, micro: 11 } as const;

/**
 * Glass recipe recreated from the Mornye look (values, not code). Blur steps 2/3/6/16 map to
 * expo-blur intensity; fills are translucent so the backdrop glows through even with no blur.
 */
export const glass = {
  blur: { soft: 30, normal: 45, strong: 65 },
  tint: 'rgba(30,30,38,0.34)',
  tintStrong: 'rgba(24,24,31,0.50)',
  /** No blur available (list rows, bubbles, Modal): still translucent, never opaque. */
  flat: 'rgba(36,36,46,0.56)',
  flatStrong: 'rgba(28,28,36,0.72)',
  rim: [
    'rgba(255,255,255,0.26)',
    'rgba(255,255,255,0.12)',
    'rgba(255,255,255,0.05)',
    'rgba(255,255,255,0.04)',
  ],
} as const;

/** Motion: durations 180/220/380 ms; press swell uses a spring (stiffness 300, light bounce). */
export const motion = { fast: 180, medium: 220, slow: 380, pressScale: 1.04 } as const;

/** Widest a message bubble row gets (avatar included), shared by every chat. */
export const BUBBLE_MAX = '84%';

/** Stable colour for a sender name. */
export function nameColor(identity: string): string {
  let h = 0;
  for (const ch of identity) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return colors.names[h % colors.names.length] as string;
}
