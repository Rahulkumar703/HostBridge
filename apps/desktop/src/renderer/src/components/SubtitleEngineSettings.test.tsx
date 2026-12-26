// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SUBTITLE_CLOUD_FREE_CREDIT_USD,
  type SubtitleCloudState,
  type SubtitleKeyView,
} from '@hostbridge/shared';
import { formatSeconds, SubtitleEngineSettings } from './SubtitleEngineSettings';

afterEach(cleanup);

const key = (id: string, label: string, over: Partial<SubtitleKeyView> = {}): SubtitleKeyView => ({
  id,
  label,
  tail: 'abcd',
  state: 'ready',
  usage: { month: '2026-12', audioSeconds: 600, billedSeconds: 3600, estimatedUsd: 0.45 },
  ...over,
});

function setup(state: SubtitleCloudState) {
  let push: (s: SubtitleCloudState) => void = () => undefined;
  const api = {
    getCloudState: vi.fn(async () => state),
    setEngine: vi.fn(async () => undefined),
    addKey: vi.fn(async () => undefined),
    renameKey: vi.fn(async () => undefined),
    removeKey: vi.fn(async () => undefined),
    recheckKeys: vi.fn(async () => undefined),
    onCloudState: vi.fn((cb: (s: SubtitleCloudState) => void) => {
      push = cb;
      return () => undefined;
    }),
  };
  render(<SubtitleEngineSettings api={api} subtitlesRunning={false} />);
  /** The keys are folded away until cloud is used. */
  const openKeys = async () =>
    fireEvent.click(
      await screen.findByRole('button', { name: /^(AssemblyAI keys|Add a key to use it)/ }),
    );
  return { api, openKeys, send: (s: SubtitleCloudState) => act(async () => push(s)) };
}

const base: SubtitleCloudState = { engine: 'local', encryptionAvailable: true, keys: [] };

describe('cloud subtitle settings', () => {
  it('starts on the local engine, and cloud is not selectable without a key', async () => {
    setup(base);
    expect(((await screen.findByLabelText(/On this PC/)) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Cloud \(AssemblyAI\)/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/never leaves this PC/)).toBeTruthy();
    expect(screen.getByText(/Sends call sound/)).toBeTruthy();
  });

  it('asks before cloud and sends the confirmation only after the click', async () => {
    const { api } = setup({ ...base, keys: [key('id-000001', 'A')] });
    await screen.findByLabelText(/On this PC/);
    await act(async () => fireEvent.click(screen.getByLabelText(/Cloud \(AssemblyAI\)/)));
    expect(api.setEngine).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog', { name: /Send audio to AssemblyAI/ })).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, use cloud' })));
    expect(api.setEngine).toHaveBeenCalledWith('cloud', true);
  });

  it('"Not now" changes nothing', async () => {
    const { api } = setup({ ...base, keys: [key('id-000001', 'A')] });
    await screen.findByLabelText(/On this PC/);
    await act(async () => fireEvent.click(screen.getByLabelText(/Cloud \(AssemblyAI\)/)));
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(api.setEngine).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('adds a key with a name, then clears the fields (the page keeps no key)', async () => {
    const { api, openKeys } = setup(base);
    await openKeys();
    expect(screen.queryByLabelText('API key')).toBeNull(); // no always-visible inputs
    fireEvent.click(screen.getByRole('button', { name: 'Add a key' }));
    expect(screen.getByRole('dialog', { name: 'Add an AssemblyAI key' })).toBeTruthy();
    const add = screen.getByRole('button', { name: 'Add key' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test key' } });
    const secret = screen.getByLabelText('API key') as HTMLInputElement;
    expect(secret.type).toBe('password');
    fireEvent.change(secret, { target: { value: 'k'.repeat(32) } });
    await act(async () => fireEvent.click(add));
    expect(api.addKey).toHaveBeenCalledWith('Test key', 'k'.repeat(32));
    // The dialog closes and takes the typed key with it: the page keeps nothing.
    expect(screen.queryByRole('dialog', { name: 'Add an AssemblyAI key' })).toBeNull();
    expect(screen.queryByLabelText('API key')).toBeNull();
  });

  it('shows only the label, the last four characters, state and local usage', async () => {
    const { send } = setup(base);
    await screen.findByLabelText(/On this PC/);
    await send({
      ...base,
      keys: [
        key('id-000001', 'Main'),
        key('id-000002', 'Spare', {
          state: 'exhausted',
          reason: 'No credit left on this account.',
        }),
      ],
      activeKeyId: 'id-000001',
    });
    const main = screen.getByLabelText('Key Main');
    expect(main.textContent).toContain('abcd');
    expect(main.textContent).toContain('In use now');
    expect(main.textContent).toContain('1 h 0 min');
    expect(main.textContent).toContain('≈ $0.45');
    expect(main.textContent).toContain('Speech');
    expect(main.textContent).toContain('Billed');
    expect(main.textContent).toContain('Cost');
    const spare = screen.getByLabelText('Key Spare');
    expect(spare.textContent).toContain('Used up');
    expect(spare.textContent).toContain('No credit left');
    expect(screen.getByText(/the cost is an estimate/)).toBeTruthy();
  });

  it('renames a key', async () => {
    const { api, openKeys } = setup({
      ...base,
      keys: [key('id-000001', 'First'), key('id-000002', 'Second')],
    });
    await openKeys();
    await screen.findByLabelText('Key First');
    expect(screen.queryByRole('button', { name: /Move .* (up|down)/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Rename Second' }));
    fireEvent.change(screen.getByLabelText('Name for Second'), { target: { value: 'Backup' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save name' })));
    expect(api.renameKey).toHaveBeenCalledWith('id-000002', 'Backup');
  });

  it('removes a key only after a confirmation, and "Keep it" cancels', async () => {
    const { api, openKeys } = setup({ ...base, keys: [key('id-000001', 'First')] });
    await openKeys();
    await screen.findByLabelText('Key First');
    fireEvent.click(screen.getByRole('button', { name: 'Remove First' }));
    expect(screen.getByRole('alertdialog', { name: 'Remove First?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(screen.queryByRole('alertdialog', { name: 'Remove First?' })).toBeNull();
    expect(api.removeKey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove First' }));
    expect(api.removeKey).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(api.removeKey).toHaveBeenCalledWith('id-000001');
  });

  it('shows the credit meter with the used share', async () => {
    await setup({ ...base, keys: [key('id-000001', 'Main')] }).openKeys();
    const meter = await screen.findByRole('meter');
    const expected = Math.round((0.45 / SUBTITLE_CLOUD_FREE_CREDIT_USD) * 100);
    expect(meter.getAttribute('aria-valuenow')).toBe(String(expected));
    expect(meter.getAttribute('aria-valuemin')).toBe('0');
    expect(meter.getAttribute('aria-valuemax')).toBe('100');
  });

  it('says "No use yet this month." and hides the stats when usage is zero', async () => {
    await setup({
      ...base,
      keys: [
        key('id-000001', 'New', {
          usage: { month: '2026-12', audioSeconds: 0, billedSeconds: 0, estimatedUsd: 0 },
        }),
      ],
    }).openKeys();
    const row = await screen.findByLabelText('Key New');
    expect(row.textContent).toContain('No use yet this month.');
    expect(row.textContent).not.toContain('Billed');
    expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('0');
  });

  it('offers "Try used-up keys again" only when a key is not ready', async () => {
    const ready = setup({ ...base, keys: [key('id-000001', 'A')] });
    await ready.openKeys();
    await screen.findByLabelText('Key A');
    expect(screen.queryByRole('button', { name: 'Try used-up keys again' })).toBeNull();
    cleanup();
    const t = setup({ ...base, keys: [key('id-000001', 'A', { state: 'exhausted' })] });
    await t.openKeys();
    const retry = await screen.findByRole('button', { name: 'Try used-up keys again' });
    await act(async () => fireEvent.click(retry));
    expect(t.api.recheckKeys).toHaveBeenCalled();
    expect(ready.api.recheckKeys).not.toHaveBeenCalled();
  });

  it('blocks adding when the PC cannot encrypt, and shows an error when saving fails', async () => {
    const t = setup({ ...base, encryptionAvailable: false });
    await t.openKeys();
    expect((screen.getByRole('button', { name: 'Add a key' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/cannot store secrets safely/)).toBeTruthy();
    expect(t.api.addKey).not.toHaveBeenCalled();
    cleanup();
    const ok = setup(base);
    ok.api.addKey.mockRejectedValueOnce(new Error('boom: SECRET'));
    await ok.openKeys();
    fireEvent.click(screen.getByRole('button', { name: 'Add a key' }));
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'k'.repeat(32) } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add key' })));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not save the key');
    expect(alert.textContent).not.toContain('SECRET');
  });

  it('folds away the keys of the engine that is not in use, one click opens them', async () => {
    setup({ ...base, keys: [key('id-000001', 'A')] });
    const fold = await screen.findByRole('button', { name: 'AssemblyAI keys (1)' });
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('list', { name: 'Saved keys' })).toBeNull();
    fireEvent.click(fold);
    expect(screen.getByRole('list', { name: 'Saved keys' })).toBeTruthy();
    cleanup();
    setup({ ...base, engine: 'cloud', keys: [key('id-000001', 'A')] });
    expect(await screen.findByRole('list', { name: 'Saved keys' })).toBeTruthy();
  });

  it('formats durations', () => {
    expect(formatSeconds(0)).toBe('0 s');
    expect(formatSeconds(59.6)).toBe('1 min');
    expect(formatSeconds(5400)).toBe('1 h 30 min');
  });
});
