import { describe, expect, it } from 'vitest';
import { createCaptureSelection } from './capture-selection';

const sources = [
  { id: 'screen:0:0', name: 'Screen 1' },
  { id: 'window:1:0', name: 'Notes' },
];

function setup() {
  let t = 1000;
  const sel = createCaptureSelection(() => t, 10_000);
  sel.setListed(sources);
  return { sel, advance: (ms: number) => (t += ms) };
}

describe('capture selection', () => {
  it('returns nothing when nothing was selected', () => {
    expect(setup().sel.take()).toBeNull();
  });

  it('rejects an id that was not listed', () => {
    const { sel } = setup();
    expect(sel.select('screen:9:9')).toBe(false);
    expect(sel.take()).toBeNull();
  });

  it('grants a listed selection once, then clears it', () => {
    const { sel } = setup();
    expect(sel.select('window:1:0')).toBe(true);
    expect(sel.take()).toEqual({ id: 'window:1:0', name: 'Notes' });
    expect(sel.take()).toBeNull();
  });

  it('expires after the time limit', () => {
    const { sel, advance } = setup();
    sel.select('screen:0:0');
    advance(10_000);
    expect(sel.take()).toBeNull();
  });

  it('is still valid just before expiry', () => {
    const { sel, advance } = setup();
    sel.select('screen:0:0');
    advance(9_999);
    expect(sel.take()?.id).toBe('screen:0:0');
  });

  it('audio-only grant is returned once, then cleared', () => {
    const { sel } = setup();
    expect(sel.takeAudioOnly()).toBe(false);
    sel.armAudioOnly();
    expect(sel.takeAudioOnly()).toBe(true);
    expect(sel.takeAudioOnly()).toBe(false);
  });

  it('audio-only grant expires at the time limit', () => {
    const { sel, advance } = setup();
    sel.armAudioOnly();
    advance(10_000);
    expect(sel.takeAudioOnly()).toBe(false);
  });

  it('a new listing drops the old selection and ids', () => {
    const { sel } = setup();
    sel.select('screen:0:0');
    sel.setListed([{ id: 'screen:1:0', name: 'Screen 2' }]);
    expect(sel.take()).toBeNull();
    expect(sel.select('screen:0:0')).toBe(false);
  });
});
