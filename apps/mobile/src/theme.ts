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
  glassBorder: 'rgba(255,255,255,0.08)',
  glassHighlight: 'rgba(255,255,255,0.12)',
  // Sender name colours (same cool palette as the desktop subtitles).
  names: ['#7fd6e8', '#a9b8ff', '#c9a6ff', '#f0a6e0', '#8fe3b8', '#c4e57a', '#8ec5ff', '#7fe0d0'],
} as const;

export const radius = { card: 22, field: 14, tile: 20, pill: 999, bar: 26, sheet: 26 } as const;

/** Stable colour for a sender name. */
export function nameColor(identity: string): string {
  let h = 0;
  for (const ch of identity) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return colors.names[h % colors.names.length] as string;
}
