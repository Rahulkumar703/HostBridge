// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSubtitles } from '../hooks/useSubtitles';
import type { SubtitleStatus, SubtitlesAdapter, SubtitleTextEvent } from '../subtitles/types';
import { SubtitleToggle } from './SubtitleToggle';

function fakeAdapter() {
  let onText: (e: SubtitleTextEvent) => void = () => undefined;
  let onStatus: (s: SubtitleStatus) => void = () => undefined;
  const adapter = {
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    getStatus: vi.fn(async () => ({ state: 'off' }) as SubtitleStatus),
    onStatus: (cb: (s: SubtitleStatus) => void) => {
      onStatus = cb;
      return () => undefined;
    },
    onListening: () => () => undefined,
    onText: (cb: (e: SubtitleTextEvent) => void) => {
      onText = cb;
      return () => undefined;
    },
    pushPcm: vi.fn(),
  } as unknown as SubtitlesAdapter;
  return {
    adapter,
    status: (s: SubtitleStatus) => onStatus(s),
    text: (e: SubtitleTextEvent) => onText(e),
  };
}

function Harness({
  adapter,
  copy,
  inCall = true,
  autoCopyLines = true,
}: {
  adapter: SubtitlesAdapter;
  copy(t: string): Promise<void>;
  inCall?: boolean;
  autoCopyLines?: boolean;
}) {
  const subtitles = useSubtitles({ adapter, copyText: copy, inCall, autoCopyLines });
  return (
    <>
      <SubtitleToggle subtitles={subtitles} />
      <p data-testid="lines">{subtitles.lines.map((line) => line.text).join('|')}</p>
    </>
  );
}

const turnOn = () =>
  act(async () => fireEvent.click(screen.getByRole('button', { name: 'Turn captions on' })));

afterEach(cleanup);

describe('subtitles on and off', () => {
  it('starts the engine, badges cloud subtitles, and drops every line on leaving', async () => {
    const f = fakeAdapter();
    const copy = vi.fn(async () => undefined);
    const { rerender } = render(<Harness adapter={f.adapter} copy={copy} />);
    await turnOn();
    expect(f.adapter.start).toHaveBeenCalled();
    await act(async () => f.status({ state: 'on', engine: 'cloud' }));
    expect(screen.getByTestId('cloud-badge')).toBeTruthy();
    await act(async () => f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true }));
    expect(screen.getByTestId('lines').textContent).toBe('hello');
    rerender(<Harness adapter={f.adapter} copy={copy} inCall={false} />);
    expect(f.adapter.stop).toHaveBeenCalled();
    expect(screen.getByTestId('lines').textContent).toBe('');
    expect(screen.queryByTestId('cloud-badge')).toBeNull();
  });

  it('auto-copies each finished line once, never partial text', async () => {
    const f = fakeAdapter();
    const copy = vi.fn(async () => undefined);
    render(<Harness adapter={f.adapter} copy={copy} />);
    await turnOn();
    await act(async () => {
      f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true });
      f.text({ sourceId: 'mic:b', seq: 1, text: 'there', final: false });
    });
    expect(copy).toHaveBeenCalledTimes(1);
    expect(copy).toHaveBeenLastCalledWith('hello');
    await act(async () =>
      f.text({ sourceId: 'mic:a', seq: 1, text: 'hello!', final: true, replaces: true }),
    );
    expect(copy).toHaveBeenCalledTimes(1);
    await act(async () => f.text({ sourceId: 'mic:b', seq: 2, text: 'there.', final: true }));
    expect(copy).toHaveBeenLastCalledWith('there.');
  });

  it('does not copy unless auto copy is on', async () => {
    const f = fakeAdapter();
    const copy = vi.fn(async () => undefined);
    render(<Harness adapter={f.adapter} copy={copy} autoCopyLines={false} />);
    await turnOn();
    await act(async () => f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true }));
    expect(copy).not.toHaveBeenCalled();
  });
});
