import { DEFAULT_KEY_ENABLED } from '@hostbridge/shared';
import { describe, expect, it, vi } from 'vitest';
import { createKeyEnabledService } from './key-enabled-service';

function setup(over: { apply?: boolean; persistFails?: boolean } = {}) {
  const applyGlobal = vi.fn(() => over.apply ?? true);
  const persist = vi.fn(async () => {
    if (over.persistFails) throw new Error('disk');
  });
  const onChanged = vi.fn();
  const service = createKeyEnabledService(
    { ...DEFAULT_KEY_ENABLED },
    { applyGlobal, persist, onChanged },
  );
  return { applyGlobal, persist, onChanged, service };
}

describe('key enabled service', () => {
  it('starts from the given defaults: capture key off, the rest on', () => {
    const { service } = setup();
    expect(service.get().toggleCaptureVisibility).toBe(false);
    expect(service.get().toggleWindow).toBe(true);
  });

  it('registers a global key when switched on and saves', async () => {
    const t = setup();
    const result = await t.service.set('toggleCaptureVisibility', true);
    expect(t.applyGlobal).toHaveBeenCalledWith('toggleCaptureVisibility', true);
    expect(result.ok).toBe(true);
    expect(t.service.get().toggleCaptureVisibility).toBe(true);
    expect(t.persist).toHaveBeenCalledOnce();
  });

  it('frees the key when switched off and reports it', async () => {
    const t = setup();
    await t.service.set('nudgeLeft', false);
    expect(t.applyGlobal).toHaveBeenCalledWith('nudgeLeft', false);
    expect(t.onChanged).toHaveBeenCalledWith('nudgeLeft', false);
  });

  it('stays off and reports unavailable when another app owns the key', async () => {
    const t = setup({ apply: false });
    const result = await t.service.set('toggleCaptureVisibility', true);
    expect(result).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(result.enabled.toggleCaptureVisibility).toBe(false);
    expect(t.persist).not.toHaveBeenCalled();
  });

  it('only stores in-app mappings; nothing is registered', async () => {
    const t = setup();
    const result = await t.service.set('toggleMicrophone', false);
    expect(result.ok).toBe(true);
    expect(t.applyGlobal).not.toHaveBeenCalled();
    expect(t.service.get().toggleMicrophone).toBe(false);
  });

  it('undoes the change when it cannot be saved', async () => {
    const t = setup({ persistFails: true });
    const result = await t.service.set('toggleCaptureVisibility', true);
    expect(result.ok).toBe(false);
    expect(t.applyGlobal).toHaveBeenLastCalledWith('toggleCaptureVisibility', false);
    expect(t.service.get().toggleCaptureVisibility).toBe(false);
  });
});
