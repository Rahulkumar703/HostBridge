// Pure call-screen layout logic (pin rules, stage and strip choice, viewing quality plan).
// No React Native imports, so it is unit tested in node.
import type { ViewerQuality } from '@hostbridge/shared';

export type TileKind = 'camera' | 'screen';

export interface TileRef {
  key: string;
  identity: string;
  kind: TileKind;
  isLocal: boolean;
}

export const tileKey = (identity: string, kind: TileKind): string => `${identity}:${kind}`;

// ------------------------------------------------------------------ pin rules

export interface PinState {
  key: string | null;
  /** True when the user chose the pin; a new screen share never replaces a manual pin. */
  manual: boolean;
}

export type PinEvent =
  | { type: 'toggle'; key: string }
  | { type: 'share-added'; key: string }
  | { type: 'gone'; key: string };

export const NO_PIN: PinState = { key: null, manual: false };

export function reducePin(state: PinState, event: PinEvent): PinState {
  switch (event.type) {
    case 'toggle':
      return state.key === event.key ? NO_PIN : { key: event.key, manual: true };
    case 'share-added':
      return state.manual && state.key !== null ? state : { key: event.key, manual: false };
    case 'gone':
      return state.key === event.key ? NO_PIN : state;
  }
}

/** Share keys in arrival order: still-present ones keep their place, new ones go last (newest). */
export function orderShares(previous: readonly string[], current: readonly string[]): string[] {
  const now = new Set(current);
  const kept = previous.filter((k) => now.has(k));
  const have = new Set(kept);
  return [...kept, ...current.filter((k) => !have.has(k))];
}

/** Share keys present now that were not in the previous list. */
export function newShareKeys(previous: readonly string[], current: readonly string[]): string[] {
  const had = new Set(previous);
  return current.filter((k) => !had.has(k));
}

// --------------------------------------------------------------------- layout

export type StripPlacement = 'bottom' | 'right';

/** Portrait puts the camera strip under the stage, landscape at the right edge. */
export function stripPlacementFor(width: number, height: number): StripPlacement {
  return width > height ? 'right' : 'bottom';
}

export interface CallLayout {
  /** 'stage' = one big tile plus a camera strip; 'grid' = plain grid of remote cameras. */
  mode: 'stage' | 'grid';
  stage: TileRef | null;
  strip: TileRef[];
  stripPlacement: StripPlacement;
  /** Grid mode only: remote camera tiles. */
  grid: TileRef[];
  /** Grid mode only: my camera floats in a corner. */
  floatingSelf: TileRef | null;
}

export interface LayoutInput {
  /** Every available tile: cameras of everyone and screen shares. */
  tiles: readonly TileRef[];
  /** Screen-share keys, oldest first (see orderShares). */
  shareOrder: readonly string[];
  pinnedKey: string | null;
  selfHidden: boolean;
  width: number;
  height: number;
}

export function buildLayout(input: LayoutInput): CallLayout {
  const byKey = new Map(input.tiles.map((t) => [t.key, t]));
  const pinned = input.pinnedKey ? byKey.get(input.pinnedKey) : undefined;
  const newestShare = [...input.shareOrder]
    .reverse()
    .map((k) => byKey.get(k))
    .find((t) => t !== undefined);
  const stage = pinned ?? newestShare ?? null;
  const placement = stripPlacementFor(input.width, input.height);
  const visible = input.tiles.filter(
    (t) => t.key === stage?.key || !(input.selfHidden && t.isLocal && t.kind === 'camera'),
  );
  if (stage) {
    const rest = visible.filter((t) => t.key !== stage.key);
    const strip = [
      ...rest.filter((t) => t.kind === 'screen'),
      ...rest.filter((t) => t.kind === 'camera'),
    ];
    return { mode: 'stage', stage, strip, stripPlacement: placement, grid: [], floatingSelf: null };
  }
  const self = visible.find((t) => t.isLocal && t.kind === 'camera') ?? null;
  return {
    mode: 'grid',
    stage: null,
    strip: [],
    stripPlacement: placement,
    grid: visible.filter((t) => !t.isLocal && t.kind === 'camera'),
    floatingSelf: self,
  };
}

// --------------------------------------------------------------- viewing plan

export interface ViewingEntry {
  key: string;
  identity: string;
  kind: TileKind;
  /** False pauses the download and the rendering of this remote track. */
  enabled: boolean;
  quality: ViewerQuality;
}

export interface ViewingInput {
  layout: CallLayout;
  globalQuality: ViewerQuality;
  overrides: Readonly<Record<string, ViewerQuality | undefined>>;
  /** The chat panel covers the video: nothing is shown, so nothing is received. */
  videoCovered: boolean;
  stripCollapsed: boolean;
}

/** What to receive for each remote tile: the stage at the chosen quality, strip tiles low, hidden ones off. */
export function viewingPlan(input: ViewingInput): ViewingEntry[] {
  const { layout } = input;
  const entry = (t: TileRef, enabled: boolean, quality: ViewerQuality): ViewingEntry => ({
    key: t.key,
    identity: t.identity,
    kind: t.kind,
    enabled,
    quality,
  });
  const chosen = (t: TileRef) => input.overrides[t.key] ?? input.globalQuality;
  const out: ViewingEntry[] = [];
  if (layout.stage && !layout.stage.isLocal) {
    out.push(entry(layout.stage, !input.videoCovered, chosen(layout.stage)));
  }
  for (const t of layout.strip) {
    if (t.isLocal) continue;
    out.push(entry(t, !input.videoCovered && !input.stripCollapsed, 'low'));
  }
  for (const t of layout.grid) out.push(entry(t, !input.videoCovered, chosen(t)));
  return out;
}

// ---------------------------------------------------------------------- stats

export interface MeasuredVideo {
  width?: number;
  height?: number;
  fps?: number;
}

/** "1280x720@30" from live numbers, else the fallback text (selected preset), else null. */
export function formatStats(
  measured: MeasuredVideo | undefined,
  fallback: string | null,
): string | null {
  if (measured?.width && measured.height) {
    const fps = measured.fps ? `@${Math.round(measured.fps)}` : '';
    return `${Math.round(measured.width)}x${Math.round(measured.height)}${fps}`;
  }
  return fallback;
}
