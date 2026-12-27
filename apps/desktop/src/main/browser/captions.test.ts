import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCaptions, DRAG_INTERVAL_MS } from './captions';

type Handler = (...a: unknown[]) => void;

function setup() {
  const handlers: Record<string, Handler> = {};
  const finish: (() => void)[] = [];
  const contents = {
    on: (name: string, fn: Handler) => (handlers[name] = fn),
    loadURL: vi.fn(() => Promise.resolve()),
    executeJavaScript: vi.fn((code: string) => {
      void code;
      return new Promise<void>((resolve) => finish.push(resolve));
    }),
    isDestroyed: () => false,
    close: vi.fn(),
  };
  const view = {
    webContents: contents,
    setVisible: vi.fn(),
    setBounds: vi.fn(),
    setBackgroundColor: vi.fn(),
  };
  const contentView = { addChildView: vi.fn(), removeChildView: vi.fn() };
  const deps = {
    win: {
      contentView,
      getContentBounds: () => ({ x: 0, y: 0, width: 800, height: 600 }),
      isDestroyed: () => false,
    } as never,
    createView: vi.fn(() => view as never),
    url: 'app://hostbridge/captions.html',
    focusSite: vi.fn(),
    sendDrag: vi.fn(),
    detach: vi.fn(),
    log: vi.fn(),
  };
  const captions = createCaptions(deps);
  const emit = (name: string, ...args: unknown[]) => handlers[name]?.({}, ...args);
  const mouse = (type: string, globalY: number, button = 'left') =>
    emit('before-mouse-event', { type, globalY, button, x: 0, y: 0 });
  const set = (text: string) =>
    captions.set({
      rect: { x: 10, y: 500, width: 5000, height: 60 },
      compact: true,
      rows: [{ name: '', tone: 0, text }],
    });
  return { captions, deps, view, contents, contentView, finish, emit, mouse, set };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('captions view', () => {
  it('is transparent, loads the app page, and shows only when drawn and the website is', async () => {
    const t = setup();
    t.captions.show(true);
    t.captions.set(null);
    expect(t.deps.createView).not.toHaveBeenCalled();
    t.set('one');
    expect(t.view.setBackgroundColor).toHaveBeenCalledWith('#00000000');
    expect(t.contents.loadURL).toHaveBeenCalledWith('app://hostbridge/captions.html');
    expect(t.view.setVisible).toHaveBeenLastCalledWith(false);
    t.emit('did-finish-load');
    expect(t.view.setVisible).toHaveBeenLastCalledWith(false); // not drawn yet
    t.finish[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.view.setBounds).toHaveBeenLastCalledWith({ x: 10, y: 500, width: 790, height: 60 });
    expect(t.view.setVisible).toHaveBeenLastCalledWith(true);
    t.captions.show(false);
    expect(t.view.setVisible).toHaveBeenLastCalledWith(false);
    t.captions.show(true);
    t.captions.set(null);
    expect(t.view.setVisible).toHaveBeenLastCalledWith(false);
    t.captions.raise();
    expect(t.contentView.addChildView).toHaveBeenLastCalledWith(t.view);
  });

  it('empties the page when captions go, and never shows the old lines again', async () => {
    const t = setup();
    const drawn = async () => {
      t.finish.at(-1)?.();
      await vi.advanceTimersByTimeAsync(0);
    };
    t.captions.show(true);
    t.set('old');
    t.emit('did-finish-load');
    await drawn();
    t.captions.set(null);
    expect(t.contents.executeJavaScript.mock.calls.at(-1)?.[0]).toContain('"rows":[]');
    await drawn();
    expect(t.view.setVisible).toHaveBeenLastCalledWith(false);
    t.set('new');
    expect(t.view.setVisible).toHaveBeenLastCalledWith(false);
    await drawn();
    expect(t.view.setVisible).toHaveBeenLastCalledWith(true);
  });

  it('runs one page call at a time and keeps only the latest rows, as data', async () => {
    const t = setup();
    t.set('one');
    expect(t.contents.executeJavaScript).not.toHaveBeenCalled(); // still loading
    t.emit('did-finish-load');
    t.set('two');
    t.set('"); alert(1); ("');
    expect(t.contents.executeJavaScript).toHaveBeenCalledTimes(1);
    t.finish[0]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.contents.executeJavaScript).toHaveBeenCalledTimes(2);
    const code = t.contents.executeJavaScript.mock.calls[1]?.[0] ?? '';
    expect(code.startsWith('window.hbCaptions?.({')).toBe(true);
    expect(code).toContain('"text":"\\"); alert(1); (\\""');
    t.finish[1]?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.contents.executeJavaScript).toHaveBeenCalledTimes(2);
  });

  it('reports a drag by screen position, coalesced, and gives the keyboard back', () => {
    const t = setup();
    t.set('one');
    t.mouse('mouseMove', 50);
    t.mouse('mouseDown', 100);
    t.mouse('mouseMove', 110);
    t.mouse('mouseMove', 125);
    expect(t.deps.sendDrag).not.toHaveBeenCalled();
    vi.advanceTimersByTime(DRAG_INTERVAL_MS);
    expect(t.deps.sendDrag.mock.calls).toEqual([[{ dy: 25, done: false }]]);
    t.mouse('mouseMove', 120);
    t.mouse('mouseUp', 120);
    expect(t.deps.sendDrag.mock.calls.slice(1)).toEqual([
      [{ dy: -5, done: false }],
      [{ dy: 0, done: true }],
    ]);
    vi.runAllTimers();
    expect(t.deps.focusSite).toHaveBeenCalled();
    t.mouse('mouseMove', 300);
    vi.runAllTimers();
    expect(t.deps.sendDrag).toHaveBeenCalledTimes(3);
  });

  it('moves to its own window by its button only', () => {
    const t = setup();
    t.set('one');
    t.emit('did-navigate-in-page', 'app://hostbridge/captions.html#other');
    expect(t.deps.detach).not.toHaveBeenCalled();
    t.emit('did-navigate-in-page', 'app://hostbridge/captions.html#move-1');
    expect(t.deps.detach).toHaveBeenCalledTimes(1);
  });

  it('is made again at the next rows after its process died, and never logs text', () => {
    const t = setup();
    t.set('secret');
    t.emit('render-process-gone', { reason: 'crashed' });
    expect(t.contentView.removeChildView).toHaveBeenCalledWith(t.view);
    expect(t.contents.close).toHaveBeenCalled();
    expect(t.deps.createView).toHaveBeenCalledTimes(1);
    t.set('secret');
    expect(t.deps.createView).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(t.deps.log.mock.calls)).not.toContain('secret');
  });
});
