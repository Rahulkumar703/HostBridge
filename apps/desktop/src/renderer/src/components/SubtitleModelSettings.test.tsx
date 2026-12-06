// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
    selectModel: vi.fn(async (id: SubtitleModelId) => {
      current = { ...current, selected: id };
    }),
    downloadModel: vi.fn(async () => undefined),
    cancelDownload: vi.fn(async () => undefined),
    removeModel: vi.fn(async () => undefined),
    getTerms: vi.fn(async () => ['Kubernetes']),
    setTerms: vi.fn(async () => undefined),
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

const card = (name: RegExp) => screen.getByRole('radio', { name });
afterEach(cleanup);

describe('Subtitles model chooser', () => {
  it('formats sizes', () => {
    expect(formatBytes(0)).toBe('0 MB');
    expect(formatBytes(52_428_800)).toBe('50.0 MB');
  });

  it('shows one card with size, memory and status', async () => {
    setup(initial());
    await screen.findByRole('radiogroup', { name: 'Subtitle model' });
    expect(screen.getAllByRole('radio')).toHaveLength(1);
    expect(card(/110M/).getAttribute('aria-checked')).toBe('true');
    expect(within(card(/110M/)).getByText('Recommended')).toBeTruthy();
    expect(within(card(/110M/)).getByText('Not installed')).toBeTruthy();
    expect(
      within(card(/110M/)).getByText(/120 MB · about \+200 MB while subtitles are on/),
    ).toBeTruthy();
  });

  it('shows the download note for the missing selected model and downloads it', async () => {
    const { api } = setup(initial());
    await screen.findAllByRole('radio');
    expect(await screen.findByText(/Will download first \(120 MB\)/)).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Download now/ })));
    expect(api.downloadModel).toHaveBeenCalledWith('parakeet-110m');
  });

  it('shows progress for one card and can cancel', async () => {
    const { api, send } = setup(initial());
    await screen.findAllByRole('radio');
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
    await screen.findAllByRole('radio');
    fireEvent.click(screen.getByRole('button', { name: /Remove Parakeet 110M/ }));
    expect(first.api.removeModel).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Yes, remove' })));
    expect(first.api.removeModel).toHaveBeenCalledWith('parakeet-110m');
    cleanup();
    setup(initial(ready), true);
    await screen.findAllByRole('radio');
    expect(
      (screen.getByRole('button', { name: /Remove Parakeet 110M/ }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen.getByText('Applies next time you turn subtitles on.', { exact: false }),
    ).toBeTruthy();
  });

  it('loads, validates and saves technical words', async () => {
    const { api } = setup(initial());
    const box = (await screen.findByLabelText(/spell right/)) as HTMLTextAreaElement;
    await waitFor(() => expect(box.value).toBe('Kubernetes'));
    fireEvent.change(box, { target: { value: ' useEffect \n\nKubernetes\nkubernetes\n' } });
    expect(screen.getByText('2 of 200 words')).toBeTruthy();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save words' })));
    expect(api.setTerms).toHaveBeenCalledWith(['useEffect', 'Kubernetes']);
    expect(screen.getByText('Saved')).toBeTruthy();
    fireEvent.change(box, { target: { value: 'x'.repeat(61) } });
    expect(screen.getByRole('alert').textContent).toMatch(/at most 60/);
    expect((screen.getByRole('button', { name: 'Save words' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    fireEvent.change(box, {
      target: { value: Array.from({ length: 201 }, (_, i) => `w${i}`).join('\n') },
    });
    expect(screen.getByRole('alert').textContent).toMatch(/at most 200/);
  });

  it('shows an error with Retry and no raw detail', async () => {
    const { api } = setup(initial({ 'parakeet-110m': { state: 'error', message: 'raw detail' } }));
    expect((await screen.findByRole('alert')).textContent).not.toContain('raw detail');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Retry/ })));
    expect(api.downloadModel).toHaveBeenCalledWith('parakeet-110m');
  });
});
