// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SAVED_SERVERS, type EnvironmentState, type SavedServer } from '@hostbridge/shared';
import { ServerSettings, type ServerApi } from './ServerSettings';

afterEach(cleanup);

const saved = (address: string): SavedServer => ({
  id: `srv-${address.replace(/\W/g, '')}`.slice(0, 20),
  address,
});

function envState(over: Partial<EnvironmentState> = {}): EnvironmentState {
  return {
    builtin: {
      env: 'preprod',
      apiUrl: 'http://100.1.2.3:8787',
      livekitUrl: 'ws://100.1.2.3:7880',
    },
    servers: [],
    customAllowed: true,
    selection: { serverId: 'builtin' },
    active: { serverId: 'builtin' },
    ...over,
  };
}

function setup(state = envState(), online: (id: string) => boolean = () => true) {
  const api = {
    getEnvironmentState: vi.fn(async () => state),
    setEnvironmentSelection: vi.fn(async () => ({ restartRequired: true as const })),
    checkServerAddress: vi.fn<(address: string) => Promise<{ reachable: boolean }>>(async () => ({
      reachable: true,
    })),
    checkServer: vi.fn(async (id: string) => ({ reachable: online(id) })),
    addServer: vi.fn(async (address: string) => ({
      servers: [...state.servers, saved(address)],
      selection: state.selection,
    })),
    removeServer: vi.fn(async (id: string) => ({
      servers: state.servers.filter((s) => s.id !== id),
      selection: { serverId: 'builtin' },
    })),
    restartApp: vi.fn(async () => undefined),
  } satisfies ServerApi;
  render(<ServerSettings api={api} />);
  return api;
}

const tile = (name: RegExp) => screen.findByRole('radio', { name });

describe('server tiles', () => {
  it('shows the built-in server as a non-editable default tile with its address and no localhost or prod tile', async () => {
    setup();
    const builtin = await tile(/Built-in server/);
    expect(builtin.getAttribute('aria-checked')).toBe('true');
    expect(builtin.textContent).toContain('100.1.2.3:8787');
    expect(builtin.textContent).toContain('In use');
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
    expect(screen.queryByText(/localhost|Local \(dev\)|Prod|API server|LiveKit server/)).toBeNull();
    expect(screen.getAllByRole('radio')).toHaveLength(1);
  });

  it('shows Online or Offline for every tile and checks again on request', async () => {
    const other = saved('100.64.0.9');
    const api = setup(envState({ servers: [other] }), (id) => id === 'builtin');
    const builtin = await tile(/Built-in server/);
    expect(await within(builtin).findByText('Online')).toBeTruthy();
    expect(await within(await tile(/100\.64\.0\.9/)).findByText('Offline')).toBeTruthy();
    expect(api.checkServer).toHaveBeenCalledWith('builtin');
    expect(api.checkServer).toHaveBeenCalledWith(other.id);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Check servers again' })),
    );
    expect(api.checkServer).toHaveBeenCalledTimes(4);
  });

  it('switching a tile saves one id and asks to restart, closable only by its icon', async () => {
    const other = saved('100.64.0.9');
    const api = setup(envState({ servers: [other] }));
    const target = await tile(/100\.64\.0\.9/);
    await act(async () => fireEvent.click(target));
    expect(api.setEnvironmentSelection).toHaveBeenCalledWith({ serverId: other.id });
    // The dialog hides the page behind it from the accessibility tree, hence `hidden`.
    const behind = (name: RegExp) => screen.getByRole('radio', { name, hidden: true });
    expect(behind(/100\.64\.0\.9/).getAttribute('aria-checked')).toBe('true');
    expect(behind(/Built-in server/).getAttribute('aria-checked')).toBe('false');
    expect(screen.getByRole('dialog', { name: 'Restart to apply' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Later' })).toBeNull();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Restart now' })));
    expect(api.restartApp).toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Restart to apply' })).toBeNull();
  });

  it('does nothing when the selected tile is clicked again', async () => {
    const api = setup();
    const target = await tile(/Built-in server/);
    await act(async () => fireEvent.click(target));
    expect(api.setEnvironmentSelection).not.toHaveBeenCalled();
  });

  it('shows an error when the choice cannot be saved', async () => {
    const other = saved('100.64.0.9');
    const api = setup(envState({ servers: [other] }));
    api.setEnvironmentSelection.mockRejectedValueOnce(new Error('no'));
    const target = await tile(/100\.64\.0\.9/);
    await act(async () => fireEvent.click(target));
    expect(screen.getByRole('alert').textContent).toContain('Could not save');
    expect(screen.queryByRole('dialog', { name: 'Restart to apply' })).toBeNull();
  });
});

describe('add a server', () => {
  const open = async () => {
    fireEvent.click(await screen.findByRole('button', { name: 'Add a server' }));
    return screen.getByLabelText(/Server address/);
  };

  it('the + tile opens the dialog; Check and add checks, saves and shows the new tile', async () => {
    const api = setup();
    const input = await open();
    expect(screen.getByRole('dialog', { name: 'Add a server' })).toBeTruthy();
    fireEvent.change(input, { target: { value: ' 100.64.0.5 ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check and add' })));
    expect(api.checkServerAddress).toHaveBeenCalledWith('100.64.0.5');
    expect(api.addServer).toHaveBeenCalledWith('100.64.0.5', false);
    expect(screen.queryByRole('dialog', { name: 'Add a server' })).toBeNull();
    // It is selected at once, and only the restart is left to ask.
    expect(api.setEnvironmentSelection).toHaveBeenCalledWith({ serverId: saved('100.64.0.5').id });
    const added = screen.getByRole('radio', { name: /100\.64\.0\.5/, hidden: true });
    expect(added.getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Restart to apply' })).toBeTruthy();
  });

  it('shows a plain error for a silent address and adds it only with Add anyway', async () => {
    const api = setup();
    api.checkServerAddress.mockResolvedValueOnce({ reachable: false });
    fireEvent.change(await open(), { target: { value: '100.64.0.5' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check and add' })));
    expect(screen.getByRole('alert').textContent).toContain('No answer');
    expect(api.addServer).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add anyway' })));
    expect(api.addServer).toHaveBeenCalledWith('100.64.0.5', true);
    expect(screen.getByRole('radio', { name: /100\.64\.0\.5/, hidden: true })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Restart to apply' })).toBeTruthy();
  });

  it('refuses a malformed address and a duplicate without calling main', async () => {
    const api = setup(envState({ servers: [saved('100.64.0.5')] }));
    fireEvent.change(await open(), { target: { value: 'http://evil.example' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check and add' })));
    expect(screen.getByRole('alert').textContent).toContain('Enter an IP address');
    fireEvent.change(screen.getByLabelText(/Server address/), { target: { value: '100.64.0.5' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check and add' })));
    expect(screen.getByRole('alert').textContent).toContain('already in the list');
    expect(api.checkServerAddress).not.toHaveBeenCalled();
    expect(api.addServer).not.toHaveBeenCalled();
  });

  it('disables the + tile when the list is full', async () => {
    const servers = Array.from({ length: MAX_SAVED_SERVERS }, (_, i) => saved(`10.0.0.${i + 1}`));
    setup(envState({ servers }));
    const plus = await screen.findByRole('button', { name: 'List is full' });
    expect((plus as HTMLButtonElement).disabled).toBe(true);
  });

  it('offers no + tile in a prod build', async () => {
    setup(envState({ customAllowed: false }));
    await tile(/Built-in server/);
    expect(screen.queryByRole('button', { name: 'Add a server' })).toBeNull();
  });
});

describe('remove a server', () => {
  it('asks first, keeps it on Keep it, removes on confirm and asks to restart if it was in use', async () => {
    const other = saved('100.64.0.9');
    const api = setup(
      envState({
        servers: [other],
        selection: { serverId: other.id },
        active: { serverId: other.id },
      }),
    );
    await tile(/100\.64\.0\.9/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove 100.64.0.9' }));
    expect(screen.getByRole('alertdialog', { name: 'Remove this server?' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(api.removeServer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove 100.64.0.9' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(api.removeServer).toHaveBeenCalledWith(other.id);
    expect(screen.queryByRole('radio', { name: /100\.64\.0\.9/ })).toBeNull();
    expect((await tile(/Built-in server/)).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('dialog', { name: 'Restart to apply' })).toBeTruthy();
  });

  it('needs no restart when the removed server was not in use', async () => {
    const other = saved('100.64.0.9');
    setup(envState({ servers: [other] }));
    await tile(/100\.64\.0\.9/);
    fireEvent.click(screen.getByRole('button', { name: 'Remove 100.64.0.9' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(screen.queryByRole('dialog', { name: 'Restart to apply' })).toBeNull();
  });
});
