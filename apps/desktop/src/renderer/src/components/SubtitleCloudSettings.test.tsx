// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SubtitleCloudState, SubtitleKeyView } from '@hostbridge/shared';
import { formatSeconds, SubtitleCloudSettings } from './SubtitleCloudSettings';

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
    moveKey: vi.fn(async () => undefined),
    recheckKeys: vi.fn(async () => undefined),
    onCloudState: vi.fn((cb: (s: SubtitleCloudState) => void) => {
      push = cb;
      return () => undefined;
    }),
  };
  render(<SubtitleCloudSettings api={api} subtitlesRunning={false} />);
  return { api, send: (s: SubtitleCloudState) => act(async () => push(s)) };
}

const base: SubtitleCloudState = { engine: 'local', encryptionAvailable: true, keys: [] };

describe('cloud subtitle settings', () => {
  it('starts on the local engine, and cloud is not selectable without a key', async () => {
    setup(base);
    expect(((await screen.findByLabelText(/On this PC/)) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText(/Cloud \(AssemblyAI\)/) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText(/never leaves this PC/)).toBeTruthy();
    expect(screen.getByText(/Sends call audio/)).toBeTruthy();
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
    const { api } = setup(base);
    await screen.findByLabelText(/On this PC/);
    const add = screen.getByRole('button', { name: 'Add key' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Test key' } });
    const secret = screen.getByLabelText('API key') as HTMLInputElement;
    expect(secret.type).toBe('password');
    fireEvent.change(secret, { target: { value: 'k'.repeat(32) } });
    await act(async () => fireEvent.click(add));
    expect(api.addKey).toHaveBeenCalledWith('Test key', 'k'.repeat(32));
    expect(secret.value).toBe('');
    expect((screen.getByLabelText('Name') as HTMLInputElement).value).toBe('');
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
    expect(main.textContent).toContain('in use now');
    expect(main.textContent).toContain('counted by HostBridge on this PC only');
    expect(main.textContent).toContain('1 h 0 min');
    expect(main.textContent).toContain('about $0.45 (estimate');
    const spare = screen.getByLabelText('Key Spare');
    expect(spare.textContent).toContain('Used up');
    expect(spare.textContent).toContain('No credit left');
    expect(screen.getByText(/does not report remaining credit/)).toBeTruthy();
  });

  it('renames, reorders, and removes only after a confirmation', async () => {
    const { api } = setup({
      ...base,
      keys: [key('id-000001', 'First'), key('id-000002', 'Second')],
    });
    await screen.findByLabelText('Key First');
    expect(
      (screen.getByRole('button', { name: 'Move First up' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Move First down' })));
    expect(api.moveKey).toHaveBeenCalledWith('id-000001', 'down');

    fireEvent.click(screen.getByRole('button', { name: 'Rename Second' }));
    fireEvent.change(screen.getByLabelText('Name for Second'), { target: { value: 'Backup' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(api.renameKey).toHaveBeenCalledWith('id-000002', 'Backup');

    fireEvent.click(screen.getByRole('button', { name: 'Remove First' }));
    expect(api.removeKey).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(api.removeKey).toHaveBeenCalledWith('id-000001');
  });

  it('blocks adding when the PC cannot encrypt, and shows an error when saving fails', async () => {
    const t = setup({ ...base, encryptionAvailable: false });
    await screen.findByLabelText(/On this PC/);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'k'.repeat(32) } });
    expect((screen.getByRole('button', { name: 'Add key' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText(/cannot store secrets safely/)).toBeTruthy();
    cleanup();
    const ok = setup(base);
    ok.api.addKey.mockRejectedValueOnce(new Error('boom: SECRET'));
    await screen.findByLabelText(/On this PC/);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } });
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'k'.repeat(32) } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add key' })));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Could not save the key');
    expect(alert.textContent).not.toContain('SECRET');
    expect(t.api.addKey).not.toHaveBeenCalled();
  });

  it('formats durations', () => {
    expect(formatSeconds(0)).toBe('0 s');
    expect(formatSeconds(59.6)).toBe('1 min');
    expect(formatSeconds(5400)).toBe('1 h 30 min');
  });
});
