import { describe, expect, it } from 'vitest';
import {
  NO_PIN,
  buildLayout,
  formatStats,
  newShareKeys,
  orderShares,
  reducePin,
  stripPlacementFor,
  tileKey,
  viewingPlan,
  type TileRef,
} from './callLayout';

const t = (id: string, kind: 'camera' | 'screen', isLocal = false): TileRef => ({
  key: tileKey(id, kind),
  identity: id,
  kind,
  isLocal,
});
const me = t('me', 'camera', true);
const bob = t('bob', 'camera');
const bobShare = t('bob', 'screen');
const ann = t('ann', 'camera');
const annShare = t('ann', 'screen');
const base = { pinnedKey: null, selfHidden: false, width: 400, height: 800, shareOrder: [] };

describe('pin rules', () => {
  it('toggles a pin on and off', () => {
    const on = reducePin(NO_PIN, { type: 'toggle', key: 'a' });
    expect(on).toEqual({ key: 'a', manual: true });
    expect(reducePin(on, { type: 'toggle', key: 'a' })).toEqual(NO_PIN);
    expect(reducePin(on, { type: 'toggle', key: 'b' }).key).toBe('b');
  });
  it('auto-pins a new share unless the user pinned something', () => {
    expect(reducePin(NO_PIN, { type: 'share-added', key: 's' })).toEqual({
      key: 's',
      manual: false,
    });
    const manual = reducePin(NO_PIN, { type: 'toggle', key: 'a' });
    expect(reducePin(manual, { type: 'share-added', key: 's' })).toBe(manual);
    const auto = { key: 's1', manual: false };
    expect(reducePin(auto, { type: 'share-added', key: 's2' }).key).toBe('s2');
  });
  it('drops the pin when its tile goes away', () => {
    expect(reducePin({ key: 'a', manual: true }, { type: 'gone', key: 'a' })).toEqual(NO_PIN);
    const keep = { key: 'a', manual: true };
    expect(reducePin(keep, { type: 'gone', key: 'z' })).toBe(keep);
  });
  it('orders shares oldest first and finds new ones', () => {
    expect(orderShares(['a', 'b'], ['b', 'c', 'a'])).toEqual(['a', 'b', 'c']);
    expect(orderShares(['a', 'b'], ['b'])).toEqual(['b']);
    expect(newShareKeys(['a'], ['a', 'b'])).toEqual(['b']);
  });
});

describe('layout', () => {
  it('uses a grid with a floating self view when nobody shares', () => {
    const l = buildLayout({ ...base, tiles: [me, bob] });
    expect(l.mode).toBe('grid');
    expect(l.grid).toEqual([bob]);
    expect(l.floatingSelf).toBe(me);
  });
  it('hides my floating tile when self view is off', () => {
    expect(buildLayout({ ...base, tiles: [me, bob], selfHidden: true }).floatingSelf).toBeNull();
  });
  it('puts the newest share on the stage and every camera in the strip', () => {
    const l = buildLayout({
      ...base,
      tiles: [bobShare, annShare, me, bob, ann],
      shareOrder: [bobShare.key, annShare.key],
    });
    expect(l.stage).toBe(annShare);
    expect(l.strip).toEqual([bobShare, me, bob, ann]);
    expect(l.floatingSelf).toBeNull();
  });
  it('lets a pin override the newest share, including a camera', () => {
    const tiles = [bobShare, annShare, me, bob];
    const order = [bobShare.key, annShare.key];
    expect(buildLayout({ ...base, tiles, shareOrder: order, pinnedKey: bobShare.key }).stage).toBe(
      bobShare,
    );
    const cam = buildLayout({ ...base, tiles: [me, bob], pinnedKey: bob.key });
    expect(cam.mode).toBe('stage');
    expect(cam.strip).toEqual([me]);
  });
  it('removes my camera from the strip when hidden, unless it is pinned', () => {
    const tiles = [bobShare, me, bob];
    const o = { ...base, tiles, shareOrder: [bobShare.key], selfHidden: true };
    expect(buildLayout(o).strip).toEqual([bob]);
    expect(buildLayout({ ...o, pinnedKey: me.key }).stage).toBe(me);
  });
  it('ignores a pin whose tile is gone', () => {
    expect(buildLayout({ ...base, tiles: [me, bob], pinnedKey: 'x:camera' }).mode).toBe('grid');
  });
  it('places the strip at the bottom in portrait and on the right in landscape', () => {
    expect(stripPlacementFor(400, 800)).toBe('bottom');
    expect(stripPlacementFor(800, 400)).toBe('right');
    const tiles = [bobShare, me];
    const o = { ...base, tiles, shareOrder: [bobShare.key] };
    expect(buildLayout(o).stripPlacement).toBe('bottom');
    expect(buildLayout({ ...o, width: 800, height: 400 }).stripPlacement).toBe('right');
  });
});

describe('viewing plan', () => {
  const layout = buildLayout({
    ...base,
    tiles: [bobShare, me, bob, ann],
    shareOrder: [bobShare.key],
  });
  const plan = (o: object) =>
    viewingPlan({
      layout,
      globalQuality: 'auto',
      overrides: {},
      videoCovered: false,
      stripCollapsed: false,
      ...o,
    });
  it('gives the stage the chosen quality and strip tiles low', () => {
    const p = plan({ globalQuality: 'medium', overrides: { [bobShare.key]: 'high' } });
    expect(p.find((e) => e.key === bobShare.key)).toMatchObject({ enabled: true, quality: 'high' });
    expect(p.filter((e) => e.key !== bobShare.key).every((e) => e.quality === 'low')).toBe(true);
    expect(p.some((e) => e.identity === 'me')).toBe(false);
  });
  it('pauses strip tiles when collapsed and everything when covered', () => {
    expect(
      plan({ stripCollapsed: true })
        .filter((e) => e.enabled)
        .map((e) => e.key),
    ).toEqual([bobShare.key]);
    expect(plan({ videoCovered: true }).every((e) => !e.enabled)).toBe(true);
  });
  it('uses the global quality for grid tiles', () => {
    const grid = buildLayout({ ...base, tiles: [me, bob] });
    const p = viewingPlan({
      layout: grid,
      globalQuality: 'low',
      overrides: {},
      videoCovered: false,
      stripCollapsed: false,
    });
    expect(p).toEqual([
      { key: bob.key, identity: 'bob', kind: 'camera', enabled: true, quality: 'low' },
    ]);
  });
});

describe('stats text', () => {
  it('formats live numbers, else the fallback', () => {
    expect(formatStats({ width: 1279.6, height: 720, fps: 29.7 }, 'x')).toBe('1280x720@30');
    expect(formatStats({ width: 640, height: 360 }, null)).toBe('640x360');
    expect(formatStats(undefined, '1920x1080@30')).toBe('1920x1080@30');
    expect(formatStats({}, null)).toBeNull();
  });
});
