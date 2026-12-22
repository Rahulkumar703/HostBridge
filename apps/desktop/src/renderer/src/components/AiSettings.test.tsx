// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ANSWER_MAX_KEYS_PER_PROVIDER,
  DEFAULT_ANSWER_SETTINGS,
  type AnswerKeyView,
  type AnswerProviderId,
} from '@hostbridge/shared';
import { AiSettings } from './AiSettings';

afterEach(cleanup);

const key = (id: string, label: string, over: Partial<AnswerKeyView> = {}): AnswerKeyView => ({
  id,
  label,
  last4: 'wxyz',
  enabled: true,
  state: 'ready',
  ...over,
});

function setup(
  keys: Partial<Record<AnswerProviderId, AnswerKeyView[]>> = {},
  settings: Partial<typeof DEFAULT_ANSWER_SETTINGS> = {},
) {
  const api = {
    getSettings: vi.fn(async () => ({ ...DEFAULT_ANSWER_SETTINGS, ...settings })),
    setSettings: vi.fn(async () => undefined),
    getKeys: vi.fn(async (p: AnswerProviderId) => keys[p] ?? []),
    addKey: vi.fn(async () => undefined),
    removeKey: vi.fn(async () => undefined),
    enableKey: vi.fn(async () => undefined),
    renameKey: vi.fn(async () => undefined),
    moveKey: vi.fn(async () => undefined),
    recheckKeys: vi.fn(async () => undefined),
  };
  render(<AiSettings api={api} />);
  return api;
}

describe('AI tab', () => {
  it('shows the default AI, the switches and a tile per key with its provider icon', async () => {
    setup({
      gemini: [key('key-00001', 'Main'), key('key-00002', 'Spare', { state: 'invalid' })],
      groq: [key('key-00003', 'Fast')],
    });
    expect(await screen.findByRole('radio', { name: /Groq/ })).toBeTruthy();
    expect(screen.getByRole('radio', { name: /Groq/ }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByRole('switch', { name: 'Suggest answers' })).toBeNull();
    expect(screen.getByRole('switch', { name: 'Answer automatically' })).toBeTruthy();
    expect(screen.getByRole('switch', { name: 'Include shared-screen sound' })).toBeTruthy();
    const main = await screen.findByLabelText('Key Main');
    expect(main.textContent).toContain('wxyz');
    expect(main.textContent).toContain('Ready');
    expect(main.querySelector('svg')).toBeTruthy();
    expect(main.textContent).toContain('Gemini');
    expect(screen.getByLabelText('Key Spare').textContent).toContain('Refused');
    expect(screen.getByLabelText('Key Fast').textContent).toContain('Groq');
  });

  it('choosing the default AI puts it first in the order', async () => {
    const api = setup({}, { enabled: true });
    await screen.findByRole('radio', { name: /Gemini/ });
    await act(async () => fireEvent.click(screen.getByRole('radio', { name: /Gemini/ })));
    expect(api.setSettings).toHaveBeenCalledWith(
      expect.objectContaining({ providerOrder: ['gemini', 'groq'] }),
      true,
    );
    expect(screen.getByRole('radio', { name: /Gemini/ }).getAttribute('aria-checked')).toBe('true');
  });

  it('turning answers on needs the confirmation; cancel changes nothing', async () => {
    const api = setup();
    fireEvent.click(await screen.findByRole('switch', { name: 'Answer automatically' }));
    expect(api.setSettings).not.toHaveBeenCalled();
    const dialog = screen.getByRole('alertdialog', { name: 'Turn on answers?' });
    expect(dialog.textContent).toContain('Audio is never sent');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.setSettings).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('switch', { name: 'Answer automatically' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Turn on' })));
    expect(api.setSettings).toHaveBeenCalledWith(
      { ...DEFAULT_ANSWER_SETTINGS, enabled: true, autoAnswer: true },
      true,
    );
  });

  it('shows the mode choice only when answering automatically is on', async () => {
    setup({}, { enabled: false });
    await screen.findByRole('switch', { name: 'Answer automatically' });
    expect(screen.queryByRole('tablist', { name: 'Answer mode' })).toBeNull();
    cleanup();
    setup({}, { enabled: true });
    await screen.findByRole('switch', { name: 'Answer automatically' });
    expect(screen.getByRole('tablist', { name: 'Answer mode' })).toBeTruthy();
  });

  it('turning the one switch off turns off both answers and automatic answering', async () => {
    const api = setup({}, { enabled: true, autoAnswer: true });
    const toggle = await screen.findByRole('switch', { name: 'Answer automatically' });
    await act(async () => fireEvent.click(toggle));
    expect(api.setSettings).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: false, autoAnswer: false }),
      false,
    );
  });

  it('the + tile opens the add dialog and sends the key once for the chosen provider', async () => {
    const api = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Add an AI key' }));
    const dialog = screen.getByRole('dialog', { name: 'Add an AI key' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Gemini' }));
    expect(within(dialog).getByText('How to get a key')).toBeTruthy();
    const secret = within(dialog).getByLabelText('API key') as HTMLInputElement;
    expect(secret.type).toBe('password');
    const add = within(dialog).getByRole('button', { name: 'Add key' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    const raw = 'AIza-secret-0123456789';
    fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Mine' } });
    fireEvent.change(secret, { target: { value: raw } });
    await act(async () => fireEvent.click(add));
    expect(api.addKey).toHaveBeenCalledWith({ provider: 'gemini', label: 'Mine', key: raw });
    expect(screen.queryByRole('dialog', { name: 'Add an AI key' })).toBeNull();
    expect(document.body.innerHTML).not.toContain(raw);
  });

  it('blocks adding when a provider already has the maximum number of keys', async () => {
    const many = Array.from({ length: ANSWER_MAX_KEYS_PER_PROVIDER }, (_, i) =>
      key(`key-${String(i).padStart(5, '0')}`, `K${i}`),
    );
    setup({ groq: many });
    fireEvent.click(await screen.findByRole('button', { name: 'Add an AI key' }));
    const dialog = screen.getByRole('dialog', { name: 'Add an AI key' });
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Groq' }));
    expect(within(dialog).getByRole('alert').textContent).toContain('Remove one first');
    expect(
      (within(dialog).getByRole('button', { name: 'Add key' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('enables, moves, rechecks and removes only after confirming', async () => {
    const api = setup({ gemini: [key('key-00001', 'First'), key('key-00002', 'Second')] });
    await screen.findByLabelText('Key First');
    expect(
      (screen.getByRole('button', { name: 'Move First up' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Move Second up' })));
    expect(api.moveKey).toHaveBeenCalledWith({
      provider: 'gemini',
      id: 'key-00002',
      direction: 'up',
    });
    await act(async () =>
      fireEvent.click(within(screen.getByLabelText('Key First')).getByRole('switch')),
    );
    expect(api.enableKey).toHaveBeenCalledWith({
      provider: 'gemini',
      id: 'key-00001',
      enabled: false,
    });
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Reset key states' })),
    );
    expect(api.recheckKeys).toHaveBeenCalledWith('gemini');
    expect(api.recheckKeys).toHaveBeenCalledWith('groq');
    expect(screen.getByRole('status').textContent).toMatch(/^Key states reset at .+, 2 ready$/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove First' }));
    expect(api.removeKey).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(api.removeKey).toHaveBeenCalledWith({ provider: 'gemini', id: 'key-00001' });
  });

  it('renames a key', async () => {
    const api = setup({ groq: [key('key-00001', 'Old')] });
    await screen.findByLabelText('Key Old');
    fireEvent.click(screen.getByRole('button', { name: 'Rename Old' }));
    fireEvent.change(screen.getByLabelText('Name for Old'), { target: { value: 'New' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save name' })));
    expect(api.renameKey).toHaveBeenCalledWith({
      provider: 'groq',
      id: 'key-00001',
      label: 'New',
    });
  });

  it('shows an error alert when reading fails', async () => {
    const api = {
      getSettings: vi.fn(async () => Promise.reject(new Error('x'))),
      setSettings: vi.fn(),
      getKeys: vi.fn(async () => []),
      addKey: vi.fn(),
      removeKey: vi.fn(),
      enableKey: vi.fn(),
      renameKey: vi.fn(),
      moveKey: vi.fn(),
      recheckKeys: vi.fn(),
    };
    render(<AiSettings api={api} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Could not read');
  });
});
