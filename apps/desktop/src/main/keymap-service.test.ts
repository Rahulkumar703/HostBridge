import { DEFAULT_KEYMAP } from '@hostbridge/shared';
import { describe, expect, it, vi } from 'vitest';
import { createKeymapService } from './keymap-service';

function setup(rebind = true) {
  const deps = {
    rebindGlobal: vi.fn(() => rebind),
    persist: vi.fn(async () => undefined),
  };
  return { deps, service: createKeymapService({ ...DEFAULT_KEYMAP }, deps) };
}

describe('keymap service', () => {
  it('rejects invalid accelerators', async () => {
    const { service, deps } = setup();
    expect(await service.set('toggleCamera', 'Meta+C')).toEqual({ ok: false, reason: 'invalid' });
    expect(deps.persist).not.toHaveBeenCalled();
  });

  it('rejects an accelerator used by another action, even in another modifier order', async () => {
    const { service } = setup();
    expect(await service.set('toggleCamera', 'Control+D')).toEqual({
      ok: false,
      reason: 'duplicate',
    });
  });

  it('stores an in-app key without touching the global shortcut', async () => {
    const { service, deps } = setup();
    const result = await service.set('toggleCamera', 'Alt+C');
    expect(result).toMatchObject({ ok: true });
    expect(deps.rebindGlobal).not.toHaveBeenCalled();
    expect(deps.persist).toHaveBeenCalledOnce();
    expect(service.get().toggleCamera).toBe('Alt+C');
  });

  it('rebinds the global toggle and keeps the old key on failure', async () => {
    const failing = setup(false);
    expect(await failing.service.set('toggleWindow', 'Alt+W')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(failing.service.get().toggleWindow).toBe(DEFAULT_KEYMAP.toggleWindow);
    expect(failing.deps.persist).not.toHaveBeenCalled();

    const ok = setup();
    await ok.service.set('toggleWindow', 'Alt+W');
    expect(ok.deps.rebindGlobal).toHaveBeenCalledWith('toggleWindow', 'Alt+W');
    expect(ok.service.get().toggleWindow).toBe('Alt+W');
  });

  it('rebinds a window key (move/resize) globally and keeps the old key on failure', async () => {
    const ok = setup();
    expect(await ok.service.set('nudgeLeft', 'Alt+J')).toMatchObject({ ok: true });
    expect(ok.deps.rebindGlobal).toHaveBeenCalledWith('nudgeLeft', 'Alt+J');

    const failing = setup(false);
    expect(await failing.service.set('cycleSize', 'Alt+J')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(failing.service.get().cycleSize).toBe(DEFAULT_KEYMAP.cycleSize);
  });

  it('resets to the default with null', async () => {
    const { service } = setup();
    await service.set('toggleLock', 'Alt+K');
    const result = await service.set('toggleLock', null);
    expect(result).toEqual({ ok: true, keymap: DEFAULT_KEYMAP });
  });

  it('restores the global key if saving fails', async () => {
    const { service, deps } = setup();
    deps.persist.mockRejectedValueOnce(new Error('disk'));
    expect(await service.set('toggleWindow', 'Alt+W')).toEqual({
      ok: false,
      reason: 'unavailable',
    });
    expect(deps.rebindGlobal).toHaveBeenLastCalledWith('toggleWindow', DEFAULT_KEYMAP.toggleWindow);
  });
});
