import { describe, expect, it } from 'vitest';
import { stepOpacity } from './window-opacity';

describe('stepOpacity', () => {
  it('steps by 10% in both directions', () => {
    expect(stepOpacity(1, -1)).toBe(0.9);
    expect(stepOpacity(0.9, -1)).toBe(0.8);
    expect(stepOpacity(0.5, 1)).toBe(0.6);
  });

  it('never goes above solid or below 30%', () => {
    expect(stepOpacity(1, 1)).toBe(1);
    expect(stepOpacity(0.3, -1)).toBe(0.3);
    expect(stepOpacity(0.35, -1)).toBe(0.3);
  });

  it('tidies the 256-level value Windows reports', () => {
    expect(stepOpacity(0.7019608, -1)).toBe(0.6);
    expect(stepOpacity(0.7019608, 1)).toBe(0.8);
  });
});
