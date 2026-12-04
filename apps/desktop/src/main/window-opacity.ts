import { MIN_WINDOW_OPACITY } from '@hostbridge/shared';

/** How much one key press changes the window opacity. */
export const OPACITY_STEP = 0.1;

/**
 * One step more solid (+1) or more transparent (-1), never below the minimum (so the window cannot
 * vanish) or above solid. Windows stores opacity in 256 levels, so the current value is first
 * rounded to the nearest 5%; steps then land on clean values like 90%, 80%.
 */
export function stepOpacity(current: number, direction: 1 | -1): number {
  const tidy = Math.round(current * 20) / 20;
  const next = Math.round((tidy + direction * OPACITY_STEP) * 100) / 100;
  return Math.min(1, Math.max(MIN_WINDOW_OPACITY, next));
}
