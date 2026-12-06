// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SubtitleModelEntry, SubtitleModelId, SubtitleModelsState } from '@hostbridge/shared';
import { formatBytes, SubtitleModelSettings } from './SubtitleModelSettings';

const MB = 1024 * 1024;
const entry = (
  id: SubtitleModelId,
  extra: Partial<SubtitleModelEntry> = {},
): SubtitleModelEntry => ({
  id,
  label: id,
  description: `About ${id}`,
  downloadMb: 120,
  approxExtraMemoryMb: 200,
  state: 'missing',
  installed: false,
  sizeBytes: 0,
  modelName: id,
  revision: 'r1',
  folder: 'C:\\models',
  downloadedBytes: 0,
  totalBytes: 100 * MB,
  percent: 0,
  currentFile: '',
  ...extra,
});

const initial = (over: Partial<Record<SubtitleModelId, Partial<SubtitleModelEntry>>> = {}) =>
  ({
    selected: 'parakeet-110m',
    models: (['parakeet-110m'] as const).map((id) => entry(id, over[id])),
  }) satisfies SubtitleModelsState;

function setup(first: SubtitleModelsState, running = false) {
  let push: (s: SubtitleModelsState) => void = () => undefined;
  let current = first;
  const api = {
    listModels: vi.fn(async () => current),
    downloadModel: vi.fn(async () => undefined),
    cancelDownload: vi.fn(async () => undefined),
    removeModel: vi.fn(async () => undefined),
    onModelInfo: (cb: (s: SubtitleModelsState) => void) => {
      push = cb;
      return () => undefined;
    },
  };
  render(<SubtitleModelSettings api={api} subtitlesRunning={running} />);
  return {
    api,
    send: async (s: SubtitleModelsState) => {
      current = s;
      await act(async () => push(s));
    },
  };
}

afterEach(cleanup);

describe('Subtitles model panel', () => {
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 MB');
    expect(formatBytes(52_428_800)).toBe('50.0 MB');
  });

  it('shows one card with name, size, description and status', async () => {
    setup(initial());
    const group = await screen.findByRole('group', { name: 'Parakeet 110M' });
    expect(within(group).getByText('120 MB')).toBeTruthy();
    expect(within(group).getByText('About parakeet-110m')).toBeTruthy();
    expect(within(group).getByText('Not downloaded')).toBeTruthy();
    expect(within(group).getByText(/about \+200 MB/i)).toBeTruthy();
  });

  it('downloads the model from the icon button', async () => {
    const { api } = setup(initial());
    const button = await screen.findByRole('button', { name: 'Download Parakeet 110M' });
    await act(async () => fireEvent.click(button));
    expect(api.downloadModel).toHaveBeenCalledWith('parakeet-110m');
  });

  it('shows progress for one card and can cancel', async () => {
    const { api, send } = setup(initial());
    await screen.findByRole('group', { name: 'Parakeet 110M' });
    await send(
      initial({
        'parakeet-110m': {
          state: 'downloading',
          percent: 50,
          downloadedBytes: 50 * MB,
          currentFile: 'encoder.onnx',
        },
      }),
    );
    const bar = screen.getByRole('progressbar');
    expect(bar.getAttribute('aria-valuenow')).toBe('50');
    expect(screen.getByText(/50\.0 MB of 100 MB/)).toBeTruthy();
    expect(screen.getByText('encoder.onnx')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Cancel' })));
    expect(api.cancelDownload).toHaveBeenCalled();
  });

  it('asks before removing and cannot remove the model in use', async () => {
    const ready = { 'parakeet-110m': { state: 'ready' as const, installed: true } };
    const first = setup(initial(ready));
    await screen.findByRole('group', { name: 'Parakeet 110M' });
    fireEvent.click(screen.getByRole('button', { name: /Remove Parakeet 110M/ }));
    expect(first.api.removeModel).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(first.api.removeModel).toHaveBeenCalledWith('parakeet-110m');
    cleanup();
    setup(initial(ready), true);
    await screen.findByRole('group', { name: 'Parakeet 110M' });
    expect(
      (screen.getByRole('button', { name: /Remove Parakeet 110M/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(screen.getByText(/In use now\./)).toBeTruthy();
  });

  it('shows an error with Retry and no raw detail', async () => {
    const { api } = setup(initial({ 'parakeet-110m': { state: 'error', message: 'raw detail' } }));
    expect((await screen.findByRole('alert')).textContent).not.toContain('raw detail');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Retry/ })));
    expect(api.downloadModel).toHaveBeenCalledWith('parakeet-110m');
  });
});
