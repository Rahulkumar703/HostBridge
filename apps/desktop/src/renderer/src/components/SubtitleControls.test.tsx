// @vitest-environment jsdom
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSubtitles } from '../hooks/useSubtitles';
import type { SubtitleStatus, SubtitlesAdapter, SubtitleTextEvent } from '../subtitles/types';
import { SubtitleBar, SubtitleToggle } from './SubtitleControls';

function fakeAdapter() {
  let onText: (e: SubtitleTextEvent) => void = () => undefined;
  let onStatus: (s: SubtitleStatus) => void = () => undefined;
  const adapter: SubtitlesAdapter = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    getStatus: vi.fn(async () => ({ state: 'off' }) as SubtitleStatus),
    onStatus: (cb) => {
      onStatus = cb;
      return () => undefined;
    },
    pushPcm: vi.fn(),
    onText: (cb) => {
      onText = cb;
      return () => undefined;
    },
  };
  return {
    adapter,
    text: (e: SubtitleTextEvent) => onText(e),
    status: (s: SubtitleStatus) => onStatus(s),
  };
}

function Harness({
  adapter,
  copy,
  inCall = true,
}: {
  adapter: SubtitlesAdapter;
  copy(t: string): Promise<void>;
  inCall?: boolean;
}) {
  const nameOf = (id: string) => (id === 'mic:a' ? 'Ann' : 'Guest');
  const subtitles = useSubtitles({ adapter, copyText: copy, nameOf, inCall });
  return (
    <>
      <SubtitleToggle subtitles={subtitles} />
      <SubtitleBar subtitles={subtitles} nameOf={nameOf} />
    </>
  );
}

afterEach(cleanup);

describe('subtitle controls', () => {
  it('toggles the engine and shows the indicator', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    expect(screen.queryByText('Subtitles on')).toBeNull();
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    expect(f.adapter.start).toHaveBeenCalled();
    expect(screen.getByText('Subtitles on')).toBeTruthy();
    await act(async () => f.status({ state: 'downloading', percent: 42 }));
    expect(screen.getByText(/42%/)).toBeTruthy();
    await act(async () => f.status({ state: 'error', message: 'raw detail' }));
    expect(screen.getByRole('alert').textContent).not.toContain('raw detail');
  });

  it('has the two switches, shared sound on by default', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Subtitle sources' }));
    const share = screen.getByRole('switch', { name: 'Shared screen sound' });
    const voices = screen.getByRole('switch', { name: "People's voices" });
    expect(share.getAttribute('aria-checked')).toBe('true');
    expect(voices.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(voices);
    expect(voices.getAttribute('aria-checked')).toBe('true');
  });

  it('copies one line and all lines as plain text, and clears on leave', async () => {
    const f = fakeAdapter();
    const copy = vi.fn(async () => undefined);
    const { rerender } = render(<Harness adapter={f.adapter} copy={copy} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => f.status({ state: 'on' }));
    await act(async () => {
      f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true });
      f.text({ sourceId: 'mic:b', seq: 1, text: 'there', final: false });
    });
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Copy line from Ann' })),
    );
    expect(copy).toHaveBeenLastCalledWith('Ann: hello');
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Copy all subtitles' })),
    );
    expect(copy).toHaveBeenLastCalledWith('Ann: hello\nGuest: there');
    rerender(<Harness adapter={f.adapter} copy={copy} inCall={false} />);
    expect(screen.queryByText('Subtitles on')).toBeNull();
    expect(f.adapter.stop).toHaveBeenCalled();
  });
});
