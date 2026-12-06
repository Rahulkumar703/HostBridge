import { describe, expect, it, vi } from 'vitest';
import { createCaptureVisibility } from './capture-visibility';

function setup(initial: boolean) {
  const win = { setContentProtection: vi.fn() };
  const save = vi.fn();
  const control = createCaptureVisibility(win, initial, save);
  return { win, save, control };
}

describe('capture visibility', () => {
  it('applies the saved state to the window when created', () => {
    expect(setup(false).win.setContentProtection).toHaveBeenLastCalledWith(false);
    expect(setup(true).win.setContentProtection).toHaveBeenLastCalledWith(true);
  });

  it('toggles with the right values, saves and tells listeners', () => {
    const t = setup(false);
    const listener = vi.fn();
    t.control.subscribe(listener);
    expect(t.control.toggle()).toBe(true);
    expect(t.win.setContentProtection).toHaveBeenLastCalledWith(true);
    expect(t.save).toHaveBeenLastCalledWith(true);
    expect(listener).toHaveBeenLastCalledWith(true);
    expect(t.control.toggle()).toBe(false);
    expect(t.win.setContentProtection).toHaveBeenLastCalledWith(false);
    expect(t.control.get()).toBe(false);
  });

  it('does not save or notify when the state does not change', () => {
    const t = setup(true);
    const listener = vi.fn();
    t.control.subscribe(listener);
    t.control.set(true);
    expect(t.save).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  it('applies the remembered state again on reapply (after show)', () => {
    const t = setup(true);
    t.control.set(false);
    t.win.setContentProtection.mockClear();
    t.control.reapply();
    expect(t.win.setContentProtection).toHaveBeenCalledOnce();
    expect(t.win.setContentProtection).toHaveBeenCalledWith(false);
  });

  it('stops notifying after unsubscribe', () => {
    const t = setup(true);
    const listener = vi.fn();
    t.control.subscribe(listener)();
    t.control.toggle();
    expect(listener).not.toHaveBeenCalled();
  });
});
