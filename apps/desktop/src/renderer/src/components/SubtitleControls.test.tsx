// @vitest-environment jsdom
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useSubtitles } from '../hooks/useSubtitles';
import type { SubtitleListening } from '@hostbridge/shared';
import type { SubtitleStatus, SubtitlesAdapter, SubtitleTextEvent } from '../subtitles/types';
import { SubtitleBar, SubtitleToggle } from './SubtitleControls';

function fakeAdapter() {
  let onText: (e: SubtitleTextEvent) => void = () => undefined;
  let onStatus: (s: SubtitleStatus) => void = () => undefined;
  let onListening: (e: SubtitleListening) => void = () => undefined;
  const adapter: SubtitlesAdapter = {
    onListening: (cb) => {
      onListening = cb;
      return () => undefined;
    },
    getCloudState: async () => ({ engine: 'local' as const, encryptionAvailable: true, keys: [] }),
    setEngine: async () => undefined,
    addKey: async () => undefined,
    renameKey: async () => undefined,
    removeKey: async () => undefined,
    moveKey: async () => undefined,
    recheckKeys: async () => undefined,
    onCloudState: () => () => undefined,
    start: vi.fn(async () => undefined),
    stop: vi.fn(async () => undefined),
    getStatus: vi.fn(async () => ({ state: 'off' }) as SubtitleStatus),
    onStatus: (cb) => {
      onStatus = cb;
      return () => undefined;
    },
    pushPcm: vi.fn(),
    listModels: vi.fn(async () => {
      throw new Error('unused');
    }),
    selectModel: vi.fn(async () => undefined),
    downloadModel: vi.fn(async () => undefined),
    cancelDownload: vi.fn(async () => undefined),
    removeModel: vi.fn(async () => undefined),
    onModelInfo: () => () => undefined,
    onText: (cb) => {
      onText = cb;
      return () => undefined;
    },
  };
  return {
    adapter,
    listening: (sourceId: string, speaking: boolean) =>
      onListening({ type: 'listening', sourceId, speaking }),
    text: (e: SubtitleTextEvent) => onText(e),
    status: (s: SubtitleStatus) => onStatus(s),
  };
}

function Harness({
  adapter,
  copy,
  inCall = true,
  onFull,
  autoCopyLines = true,
  scrollToLatest = false,
  peopleAllowed = true,
}: {
  adapter: SubtitlesAdapter;
  copy(t: string): Promise<void>;
  inCall?: boolean;
  onFull?(full: boolean): void;
  autoCopyLines?: boolean;
  scrollToLatest?: boolean;
  peopleAllowed?: boolean;
}) {
  const nameOf = (id: string) => (id === 'mic:a' ? 'Ann' : 'Guest');
  const subtitles = useSubtitles({ adapter, copyText: copy, nameOf, inCall, autoCopyLines });
  return (
    <>
      <SubtitleToggle subtitles={subtitles} />
      <SubtitleBar
        subtitles={subtitles}
        nameOf={nameOf}
        onFullChange={onFull}
        scrollToLatest={scrollToLatest}
        peopleAllowed={peopleAllowed}
      />
    </>
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe('subtitle drawer height', () => {
  const turnOn = async () =>
    act(async () => fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })));
  const grip = () => screen.getByRole('separator', { name: 'Resize subtitles' });

  it('restores the remembered height and ignores invalid values', async () => {
    window.localStorage.setItem('hostbridge.subtitleHeight', '220');
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await turnOn();
    expect(grip().getAttribute('aria-valuenow')).toBe('220');
    cleanup();
    window.localStorage.setItem('hostbridge.subtitleHeight', 'tall');
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await turnOn();
    expect(grip().getAttribute('aria-valuenow')).toBe('144');
  });

  it('saves the height after a key resize and keeps the grip without a resize cursor', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await turnOn();
    fireEvent.keyDown(grip(), { key: 'Home' });
    expect(window.localStorage.getItem('hostbridge.subtitleHeight')).toBe('104');
    fireEvent.doubleClick(grip());
    expect(window.localStorage.getItem('hostbridge.subtitleHeight')).toBe('144');
    expect(grip().className).not.toContain('cursor-row-resize');
  });
});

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

  it('words a subtitle service failure inside the box and offers the settings', async () => {
    const f = fakeAdapter();
    const open = vi.fn();
    function WithSettings() {
      const subtitles = useSubtitles({
        adapter: f.adapter,
        copyText: async () => undefined,
        nameOf: () => 'Ann',
        inCall: true,
      });
      return (
        <>
          <SubtitleToggle subtitles={subtitles} />
          <SubtitleBar subtitles={subtitles} nameOf={() => 'Ann'} onOpenSettings={open} />
        </>
      );
    }
    render(<WithSettings />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () =>
      f.status({ state: 'error', message: 'HTTP 1008 RAW', kind: 'subtitle-key-invalid' }),
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('Your AssemblyAI key was rejected');
    expect(alert.textContent).not.toContain('1008');
    fireEvent.click(screen.getByRole('button', { name: 'Open subtitle settings' }));
    expect(open).toHaveBeenCalledWith('subtitles');
    await act(async () => f.status({ state: 'on' }));
    expect(screen.queryByRole('alert')).toBeNull(); // clears when fixed
  });

  it('shows a global answering problem as an alert row, and not a second live region', async () => {
    const f = fakeAdapter();
    function WithProblem() {
      const subtitles = useSubtitles({
        adapter: f.adapter,
        copyText: async () => undefined,
        nameOf: () => 'Ann',
        inCall: true,
      });
      return (
        <>
          <SubtitleToggle subtitles={subtitles} />
          <SubtitleBar
            subtitles={subtitles}
            nameOf={() => 'Ann'}
            answerProblem={{ state: 'unavailable', kind: 'all-keys-out', retryMinutes: 5 }}
          />
        </>
      );
    }
    render(<WithProblem />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => f.status({ state: 'on' }));
    expect(screen.getByRole('alert').textContent).toContain('out of quota');
    expect(screen.getByRole('alert').textContent).toContain('about 5 min');
    expect(screen.getAllByRole('status')).toHaveLength(1);
  });

  it('shows Listening while a source speaks and clears it on stop and on off', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => f.status({ state: 'on' }));
    expect(screen.queryByText(/Ann is listening|Listening…/)).toBeNull();
    await act(async () => f.listening('mic:a', true));
    expect(screen.getByText('Listening… Ann')).toBeTruthy();
    await act(async () => f.listening('mic:a', false));
    expect(screen.queryByText('Listening… Ann')).toBeNull();
    await act(async () => f.listening('mic:a', true));
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles off' })),
    );
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    expect(screen.queryByText('Listening… Ann')).toBeNull();
  });

  it('has two icon switches in the subtitle panel, both on by default', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    expect(screen.queryByRole('button', { name: 'Subtitle sources' })).toBeNull(); // no dropdown
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    const share = screen.getByRole('button', { name: 'Shared screen sound' });
    const voices = screen.getByRole('button', { name: "People's voices" });
    expect(share.getAttribute('aria-pressed')).toBe('true');
    expect(voices.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(voices);
    expect(voices.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(share);
    expect(share.getAttribute('aria-pressed')).toBe('false');
  });

  it('disables a switch when Settings turned off every source behind it', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} peopleAllowed={false} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    const voices = screen.getByRole('button', { name: "People's voices" }) as HTMLButtonElement;
    expect(voices.disabled).toBe(true);
    expect(voices.getAttribute('aria-pressed')).toBe('false');
    expect(
      (screen.getByRole('button', { name: 'Shared screen sound' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('auto-copies each finished line once, never partial text, with no copy button', async () => {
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
    expect(screen.queryByRole('button', { name: /copy sentence/i })).toBeNull();
    expect(copy).toHaveBeenCalledTimes(1);
    expect(copy).toHaveBeenLastCalledWith('hello');
    // A correction or re-render does not copy again.
    await act(async () =>
      f.text({ sourceId: 'mic:a', seq: 1, text: 'hello!', final: true, replaces: true }),
    );
    rerender(<Harness adapter={f.adapter} copy={copy} />);
    expect(copy).toHaveBeenCalledTimes(1);
    await act(async () => f.text({ sourceId: 'mic:b', seq: 2, text: 'there.', final: true }));
    expect(copy).toHaveBeenCalledTimes(2);
    expect(copy).toHaveBeenLastCalledWith('there.');
    expect(screen.getByText('Auto-copied')).toBeTruthy();
    rerender(<Harness adapter={f.adapter} copy={copy} inCall={false} />);
    expect(screen.queryByText('Subtitles on')).toBeNull();
    expect(f.adapter.stop).toHaveBeenCalled();
  });

  it('does not copy finished lines unless auto copy is on', async () => {
    const f = fakeAdapter();
    const copy = vi.fn(async () => undefined);
    render(<Harness adapter={f.adapter} copy={copy} autoCopyLines={false} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true }));
    expect(copy).not.toHaveBeenCalled();
    expect(screen.queryByText('Auto-copied')).toBeNull();
  });

  it('stays silent when the automatic copy fails', async () => {
    const f = fakeAdapter();
    const copy = vi.fn(async () => {
      throw new Error('denied');
    });
    render(<Harness adapter={f.adapter} copy={copy} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true }));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Auto-copied')).toBeNull();
  });

  it('copies a line again when it is clicked and shows Copied', async () => {
    const f = fakeAdapter();
    const copy = vi.fn(async () => undefined);
    render(<Harness adapter={f.adapter} copy={copy} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true }));
    const line = screen.getByRole('button', { name: /hello/ });
    await act(async () => fireEvent.click(line));
    expect(copy).toHaveBeenCalledTimes(2);
    expect(screen.getByText('Copied')).toBeTruthy();
  });

  it('gives one person one colour for the microphone and another for the shared screen', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => {
      f.text({ sourceId: 'mic:a', seq: 1, text: 'one', final: true });
      f.text({ sourceId: 'mic:b', seq: 1, text: 'two', final: true });
      f.text({ sourceId: 'mic:a', seq: 2, text: 'three', final: true });
      f.text({ sourceId: 'share:a', seq: 1, text: 'four', final: true });
    });
    const colours = screen
      .getAllByRole('listitem')
      .map((item) => /sub-c\d/.exec(item.innerHTML)?.[0]);
    expect(colours.every(Boolean)).toBe(true);
    expect(colours[0]).toBe(colours[2]); // same person, same voice: same colour
    expect(colours[0]).not.toBe(colours[1]); // another person
    expect(colours[0]).not.toBe(colours[3]); // same person's shared screen
  });

  it('marks each run with a microphone or shared-screen label', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => {
      f.text({ sourceId: 'mic:a', seq: 1, text: 'How are you?', final: true });
      f.text({ sourceId: 'share:a', seq: 1, text: 'Movie sound', final: true });
    });
    expect(screen.getByLabelText('Microphone')).toBeTruthy();
    expect(screen.getByLabelText('Shared screen')).toBeTruthy();
  });

  it('shows the speaker name once for consecutive lines and joins partial and final', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => {
      f.text({ sourceId: 'mic:a', seq: 1, text: 'hel', final: false });
      f.text({ sourceId: 'mic:a', seq: 2, text: 'Hello.', final: true });
      f.text({ sourceId: 'mic:a', seq: 3, text: 'Second one.', final: true });
    });
    expect(screen.getAllByLabelText('Microphone')).toHaveLength(1);
  });

  it('starts a new line after a pause, keeping consecutive finals separate', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => {
      f.text({ sourceId: 'mic:a', seq: 1, text: 'first part', final: false });
      f.text({ sourceId: 'mic:a', seq: 2, text: 'First sentence.', final: true });
      f.text({ sourceId: 'mic:a', seq: 3, text: 'after', final: false });
    });
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('First sentence.');
    expect(items[1]?.textContent).toContain('after');
    expect(items[1]?.textContent).not.toContain('First sentence.');
  });

  it('resizes like a drawer: keyboard, limits, double-click reset, and expand to full', async () => {
    // jsdom has no layout: pretend the call area is 600 px tall.
    const proto = HTMLElement.prototype;
    const original = Object.getOwnPropertyDescriptor(proto, 'clientHeight');
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get: () => 600 });
    try {
      const f = fakeAdapter();
      const onFull = vi.fn();
      render(<Harness adapter={f.adapter} copy={async () => undefined} onFull={onFull} />);
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
      );
      const handle = screen.getByRole('separator', { name: 'Resize subtitles' });
      const now = () => Number(handle.getAttribute('aria-valuenow'));
      expect(handle.getAttribute('aria-valuemin')).toBe('104');
      const initial = now();
      fireEvent.keyDown(handle, { key: 'ArrowUp' });
      expect(now()).toBe(initial + 32);
      fireEvent.keyDown(handle, { key: 'End' });
      const max = now();
      expect(max).toBeGreaterThan(500);
      fireEvent.keyDown(handle, { key: 'ArrowUp' });
      expect(now()).toBe(max); // never beyond the call area
      fireEvent.keyDown(handle, { key: 'Home' });
      fireEvent.keyDown(handle, { key: 'ArrowDown' });
      expect(now()).toBe(104);
      fireEvent.doubleClick(handle);
      expect(now()).toBe(initial);
      expect(screen.getByRole('region', { name: 'Subtitles' }).style.height).toBe(`${initial}px`);
      fireEvent.click(screen.getByRole('button', { name: /Expand subtitles/ }));
      expect(now()).toBe(max);
      expect(onFull).toHaveBeenLastCalledWith(true);
      fireEvent.click(screen.getByRole('button', { name: 'Shrink subtitles' }));
      expect(now()).toBe(initial);
      expect(onFull).toHaveBeenLastCalledWith(false);
    } finally {
      if (original) Object.defineProperty(proto, 'clientHeight', original);
      else delete (proto as unknown as Record<string, unknown>)['clientHeight'];
    }
  });

  it('offers "Jump to latest" after scrolling up and hides it again', async () => {
    const f = fakeAdapter();
    render(<Harness adapter={f.adapter} copy={async () => undefined} />);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
    );
    await act(async () => f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true }));
    const list = screen.getByRole('list', { name: 'Subtitle lines' });
    Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 500 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, value: 60 });
    list.scrollTop = 0;
    fireEvent.scroll(list);
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(list.scrollTop).toBe(500);
    expect(screen.queryByRole('button', { name: 'Jump to latest' })).toBeNull();
  });

  it.each([
    [false, 0],
    [true, 500],
  ])(
    'with scroll to latest %s, a new line after scrolling up leaves the list at %s',
    async (on, top) => {
      const f = fakeAdapter();
      render(<Harness adapter={f.adapter} copy={async () => undefined} scrollToLatest={on} />);
      await act(async () =>
        fireEvent.click(screen.getByRole('button', { name: 'Turn subtitles on' })),
      );
      await act(async () => f.text({ sourceId: 'mic:a', seq: 1, text: 'hello', final: true }));
      const list = screen.getByRole('list', { name: 'Subtitle lines' });
      Object.defineProperty(list, 'scrollHeight', { configurable: true, value: 500 });
      Object.defineProperty(list, 'clientHeight', { configurable: true, value: 60 });
      list.scrollTop = 0;
      fireEvent.scroll(list);
      await act(async () => f.text({ sourceId: 'mic:b', seq: 1, text: 'next one', final: true }));
      expect(list.scrollTop).toBe(top);
    },
  );
});
