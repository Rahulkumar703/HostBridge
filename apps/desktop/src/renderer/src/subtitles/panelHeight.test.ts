import { describe, expect, it } from 'vitest';
import { computePanelMax, followPanelMax, MIN_PANEL_HEIGHT } from './panelHeight';

describe('computePanelMax', () => {
  it('leaves room for the control bar when it shows', () => {
    expect(computePanelMax(600, 56)).toBe(536);
  });
  it('reclaims the bar space when locked (nothing below)', () => {
    expect(computePanelMax(600, 0)).toBe(592);
  });
  it('never goes under the minimum or returns NaN', () => {
    expect(computePanelMax(90, 56)).toBe(MIN_PANEL_HEIGHT);
    expect(computePanelMax(Number.NaN, 0)).toBe(MIN_PANEL_HEIGHT);
  });
});

describe('followPanelMax', () => {
  it('a full drawer grows to the new maximum', () => {
    expect(followPanelMax(536, 536, 592, 144)).toBe(592);
  });
  it('a full drawer shrinks when the bar comes back', () => {
    expect(followPanelMax(592, 592, 536, 144)).toBe(536);
  });
  it('a partial drawer keeps its height if it fits', () => {
    expect(followPanelMax(300, 536, 592, 144)).toBe(300);
    expect(followPanelMax(300, 592, 250, 144)).toBe(250);
  });
  it('the default height is never treated as full', () => {
    expect(followPanelMax(144, 144, 600, 144)).toBe(144);
  });
});
