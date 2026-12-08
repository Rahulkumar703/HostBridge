// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ANSWER_SETTINGS,
  type AnswerKeyView,
  type EnvironmentState,
} from '@hostbridge/shared';
import { AnswerKeySettings } from './AnswerKeySettings';
import { AnswerSettingsPanel } from './AnswerSettingsPanel';
import { ServerSettings } from './ServerSettings';

afterEach(cleanup);

const envState = (over: Partial<EnvironmentState> = {}): EnvironmentState => ({
  choices: [
    {
      id: 'dev',
      label: 'Local (dev)',
      apiUrl: 'http://127.0.0.1:8787',
      livekitUrl: 'ws://127.0.0.1:7880',
      selectable: true,
    },
    {
      id: 'preprod',
      label: 'Preprod (Tailscale)',
      apiUrl: 'http://pre.example:8787',
      livekitUrl: 'ws://pre.example:7880',
      selectable: true,
    },
    { id: 'prod', label: 'Prod', apiUrl: null, livekitUrl: null, selectable: false },
  ],
  customAddress: null,
  customAllowed: true,
  selection: { apiId: 'dev', livekitId: 'dev' },
  active: { apiId: 'dev', livekitId: 'dev' },
  buildEnv: 'dev',
  ...over,
});

function setupServers(state = envState()) {
  const api = {
    getEnvironmentState: vi.fn(async () => state),
    setEnvironmentSelection: vi.fn(async () => ({ restartRequired: true as const })),
    checkServerAddress: vi.fn<(address: string) => Promise<{ reachable: boolean }>>(async () => ({
      reachable: true,
    })),
    setServerAddress: vi.fn<(address: string | null) => Promise<{ restartRequired: true }>>(
      async () => ({
        restartRequired: true,
      }),
    ),
    restartApp: vi.fn(async () => undefined),
  };
  render(<ServerSettings api={api} />);
  return api;
}

describe('servers', () => {
  it('preselects the saved choice, shows active and build, and has no Save yet', async () => {
    setupServers();
    const apiButton = await screen.findByRole('button', { name: /API server/ });
    expect(apiButton.textContent).toContain('Local (dev)');
    expect(apiButton.textContent).toContain('127.0.0.1:8787');
    expect(screen.getByText(/Running now:/).parentElement?.textContent).toContain('Local (dev)');
    expect(screen.getByText(/This build is for:/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('marks a choice without an address as Not set and cannot pick it', async () => {
    const api = setupServers();
    fireEvent.click(await screen.findByRole('button', { name: /API server/ }));
    const prod = screen.getByRole('option', { name: /Prod/ });
    expect(prod.textContent).toContain('Not set');
    expect(prod.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(prod);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(api.setEnvironmentSelection).not.toHaveBeenCalled();
  });

  it('warns when the two choices differ, saves, then offers Restart now and Later', async () => {
    const api = setupServers();
    fireEvent.click(await screen.findByRole('button', { name: /API server/ }));
    fireEvent.click(screen.getByRole('option', { name: /Preprod/ }));
    expect(screen.getByRole('alert').textContent).toContain('same server setup');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(api.setEnvironmentSelection).toHaveBeenCalledWith({
      apiId: 'preprod',
      livekitId: 'dev',
    });
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getByText('Restart to apply')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restart now' })));
    expect(api.restartApp).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.queryByText('Restart to apply')).toBeNull();
  });
});

describe('host PC address', () => {
  const input = () => screen.findByLabelText(/Host PC address/);
  const type = async (value: string) => fireEvent.change(await input(), { target: { value } });

  it('keeps Check and Save address disabled until something is typed and checked', async () => {
    setupServers();
    await input();
    expect((screen.getByRole('button', { name: 'Check' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(
      (screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await type('100.64.0.5');
    expect((screen.getByRole('button', { name: 'Check' }) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(
      (screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('enables Save only after a successful check, then saves and offers a restart', async () => {
    const api = setupServers();
    await type(' 100.64.0.5 ');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check' })));
    expect(api.checkServerAddress).toHaveBeenCalledWith('100.64.0.5');
    expect(screen.getByRole('status').textContent).toContain('answered');
    const save = screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    await act(async () => fireEvent.click(save));
    expect(api.setServerAddress).toHaveBeenCalledWith('100.64.0.5');
    expect(screen.getByText('Restart to apply')).toBeTruthy();
    expect(screen.getByText(/Saved address in use: 100.64.0.5/)).toBeTruthy();
  });

  it('shows no-answer and keeps Save disabled when the check fails or throws', async () => {
    const api = setupServers();
    api.checkServerAddress.mockResolvedValueOnce({ reachable: false });
    await type('100.64.0.5');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check' })));
    expect(screen.getByRole('alert').textContent).toContain('No answer');
    expect(
      (screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    api.checkServerAddress.mockRejectedValueOnce(new Error('bad shape'));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check' })));
    expect(screen.getByRole('alert').textContent).toContain('No answer');
    expect(
      (screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('disables Save again when the address is edited after a successful check', async () => {
    setupServers();
    await type('100.64.0.5');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check' })));
    await type('100.64.0.6');
    expect(
      (screen.getByRole('button', { name: 'Save address' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });

  it('shows an error when saving fails', async () => {
    const api = setupServers();
    api.setServerAddress.mockRejectedValueOnce(new Error('no'));
    await type('100.64.0.5');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check' })));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save address' })));
    expect(screen.getByRole('alert').textContent).toContain('Could not save the address');
    expect(screen.queryByText('Restart to apply')).toBeNull();
  });

  it('shows a saved address and Use the list clears it', async () => {
    const api = setupServers(envState({ customAddress: '100.64.0.5' }));
    expect(((await input()) as HTMLInputElement).value).toBe('100.64.0.5');
    expect(screen.getByText(/Saved address in use: 100.64.0.5/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Use the list' })));
    expect(api.setServerAddress).toHaveBeenCalledWith(null);
    expect(((await input()) as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Use the list' })).toBeNull();
    expect(screen.getByText('Restart to apply')).toBeTruthy();
  });

  it('has no Use the list button when no address is saved', async () => {
    setupServers();
    await input();
    expect(screen.queryByRole('button', { name: 'Use the list' })).toBeNull();
  });

  it('hides the address controls in a prod build', async () => {
    setupServers(envState({ customAllowed: false }));
    await screen.findByRole('button', { name: /API server/ });
    expect(screen.queryByLabelText(/Host PC address/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Check' })).toBeNull();
  });
});

const key = (id: string, label: string, over: Partial<AnswerKeyView> = {}): AnswerKeyView => ({
  id,
  label,
  last4: 'wxyz',
  enabled: true,
  state: 'ready',
  ...over,
});

function setupKeys(initial: AnswerKeyView[]) {
  const api = {
    getKeys: vi.fn(async () => initial),
    addKey: vi.fn(async () => undefined),
    removeKey: vi.fn(async () => undefined),
    enableKey: vi.fn(async () => undefined),
    renameKey: vi.fn(async () => undefined),
    moveKey: vi.fn(async () => undefined),
    recheckKeys: vi.fn(async () => undefined),
  };
  render(<AnswerKeySettings api={api} provider="gemini" />);
  return api;
}

describe('answer keys', () => {
  it('shows provider, model, tip, masked last 4 and state in words', async () => {
    setupKeys([key('key-00001', 'Main'), key('key-00002', 'Spare', { state: 'invalid' })]);
    const main = await screen.findByLabelText('Key Main');
    expect(main.textContent).toContain('wxyz');
    expect(main.textContent).toContain('Ready');
    expect(screen.getByLabelText('Key Spare').textContent).toContain('Refused');
    expect(screen.getByText('Gemini 3.5 Flash-Lite')).toBeTruthy();
    expect(screen.getByText(/same Google project share one limit/)).toBeTruthy();
  });

  it('sends the raw key once, with the provider, and never shows it again', async () => {
    const api = setupKeys([]);
    await screen.findByLabelText('Name');
    const secret = screen.getByLabelText('API key') as HTMLInputElement;
    expect(secret.type).toBe('password');
    const add = screen.getByRole('button', { name: 'Add key' }) as HTMLButtonElement;
    expect(add.disabled).toBe(true);
    const raw = 'AIza-secret-0123456789';
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Mine' } });
    fireEvent.change(secret, { target: { value: raw } });
    await act(async () => fireEvent.click(add));
    expect(api.addKey).toHaveBeenCalledWith({ provider: 'gemini', label: 'Mine', key: raw });
    expect(secret.value).toBe('');
    expect(document.body.innerHTML).not.toContain(raw);
  });

  it('enables, moves, rechecks and removes only after confirming', async () => {
    const api = setupKeys([key('key-00001', 'First'), key('key-00002', 'Second')]);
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
    fireEvent.click(screen.getByRole('button', { name: 'Remove First' }));
    expect(api.removeKey).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(api.removeKey).toHaveBeenCalledWith({ provider: 'gemini', id: 'key-00001' });
  });

  it('shows Resetting while resetting, then a result note that clears on the next change', async () => {
    let finish: () => void = () => undefined;
    const api = setupKeys([
      key('key-00001', 'First'),
      key('key-00002', 'Bad', { state: 'invalid' }),
    ]);
    api.recheckKeys.mockImplementation(
      () => new Promise<undefined>((r) => (finish = () => r(undefined))),
    );
    await screen.findByLabelText('Key First');
    fireEvent.click(screen.getByRole('button', { name: 'Reset key states' }));
    const busy = (await screen.findByRole('button', { name: 'Resetting...' })) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Resetting...');
    await act(async () => finish());
    expect(screen.getByRole('status').textContent).toMatch(/^Key states reset at .+, 1 ready$/);
    expect(
      (screen.getByRole('button', { name: 'Reset key states' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Move Bad up' })));
    expect(screen.getByRole('status').textContent).toBe('');
  });
});

function setupAnswers(
  enabled = false,
  lengths = { introduction: 0, resume: 0, project: 0, instructions: 0 },
  autoAnswer = false,
) {
  const api = {
    getSettings: vi.fn(async () => ({ ...DEFAULT_ANSWER_SETTINGS, enabled, autoAnswer })),
    setSettings: vi.fn(async () => undefined),
    getContextLengths: vi.fn(async () => lengths),
    setContext: vi.fn(async () => undefined),
  };
  render(<AnswerSettingsPanel api={api} />);
  return api;
}

describe('answers panel', () => {
  it('turning on needs the confirmation, then sends confirmed true', async () => {
    const api = setupAnswers();
    const toggle = await screen.findByRole('switch', { name: 'Suggest answers' });
    fireEvent.click(toggle);
    expect(api.setSettings).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Turn on answers?' });
    expect(dialog.textContent).toContain('Audio is never sent');
    expect(dialog.textContent).toContain('improve Google products');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Turn on' })));
    expect(api.setSettings).toHaveBeenCalledWith(
      { ...DEFAULT_ANSWER_SETTINGS, enabled: true },
      true,
    );
  });

  it('cancelling the confirmation changes nothing; turning off needs none', async () => {
    const api = setupAnswers();
    fireEvent.click(await screen.findByRole('switch', { name: 'Suggest answers' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.setSettings).not.toHaveBeenCalled();
    cleanup();
    const on = setupAnswers(true);
    fireEvent.click(await screen.findByRole('switch', { name: 'Suggest answers' }));
    await act(async () => undefined);
    expect(on.setSettings).toHaveBeenCalledWith(
      { ...DEFAULT_ANSWER_SETTINGS, enabled: false },
      false,
    );
  });

  it('changes mode and provider order', async () => {
    const api = setupAnswers(true, undefined, true);
    const every = await screen.findByRole('tab', { name: 'Every line' });
    await act(async () => fireEvent.click(every));
    expect(api.setSettings).toHaveBeenCalledWith(
      { ...DEFAULT_ANSWER_SETTINGS, enabled: true, autoAnswer: true, mode: 'every' },
      true,
    );
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Move Groq up' })));
    expect(api.setSettings).toHaveBeenLastCalledWith(
      expect.objectContaining({ providerOrder: ['groq', 'gemini'] }),
      true,
    );
  });

  it('shows counters with the caps and has no maxLength that would hide the message', async () => {
    setupAnswers();
    const intro = (await screen.findByLabelText('Introduction')) as HTMLTextAreaElement;
    expect(intro.hasAttribute('maxlength')).toBe(false);
    expect(screen.getByText('0 / 8000')).toBeTruthy();
    expect(screen.getByText('0 / 6000')).toBeTruthy();
    fireEvent.change(intro, { target: { value: 'hello' } });
    expect(screen.getByText('5 / 2000')).toBeTruthy();
  });

  it('pasting 6000 characters into the 2000 field shows the message and clamps', async () => {
    setupAnswers();
    const intro = (await screen.findByLabelText('Introduction')) as HTMLTextAreaElement;
    fireEvent.change(intro, { target: { value: 'y'.repeat(6000) } });
    expect(intro.value.length).toBe(2000);
    expect(screen.getByText('2000 / 2000')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('Too long, cut to 2000 characters.');
  });

  it('clamps an over-cap value (programmatic or pasted) and says so', async () => {
    const api = setupAnswers();
    const resume = (await screen.findByLabelText('Resume')) as HTMLTextAreaElement;
    fireEvent.change(resume, { target: { value: 'x'.repeat(8500) } });
    expect(resume.value.length).toBe(8000);
    expect(screen.getByText('8000 / 8000')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('cut to 8000');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })));
    expect(api.setContext).toHaveBeenCalledWith({ resume: 'x'.repeat(8000) });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('context is write-only: only the saved length shows, edits replace, Clear empties', async () => {
    const api = setupAnswers(false, { introduction: 120, resume: 0, project: 0, instructions: 0 });
    const intro = (await screen.findByLabelText('Introduction')) as HTMLTextAreaElement;
    expect(screen.getByText('Saved (120 characters)')).toBeTruthy();
    expect(intro.value).toBe('');
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Project'), { target: { value: 'New project' } });
    fireEvent.click(screen.getByRole('button', { name: 'Clear saved Introduction' }));
    expect(screen.getByText('Will be cleared when you save.')).toBeTruthy();
    await act(async () => fireEvent.click(save));
    expect(api.setContext).toHaveBeenCalledWith({ introduction: '', project: 'New project' });
    expect(api.getContextLengths).toHaveBeenCalledTimes(2);
  });

  it('shows an error alert when reading fails', async () => {
    const api = {
      getSettings: vi.fn(async () => Promise.reject(new Error('x'))),
      setSettings: vi.fn(),
      getContextLengths: vi.fn(async () => ({
        introduction: 0,
        resume: 0,
        project: 0,
        instructions: 0,
      })),
      setContext: vi.fn(),
    };
    render(<AnswerSettingsPanel api={api} />);
    expect((await screen.findByRole('alert')).textContent).toContain('Could not read');
  });
});
