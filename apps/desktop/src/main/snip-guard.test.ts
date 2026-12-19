import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createSnipGuard,
  hasSnippingProcess,
  hasVisibleSnippingWindow,
  snippingKind,
  SNIP_CHECK_DELAY_MS,
  SNIP_SUSPEND_TIMEOUT_MS,
} from './snip-guard';

const SNIP =
  '"System","4","Services","0","1 K"\r\n"ScreenClippingHost.exe","77","Console","1","9 K"\r\n';
const NONE = '"System","4","Services","0","1 K"\r\n"chrome.exe","9","Console","1","9 K"\r\n';

function setup(
  opts: {
    list?: () => Promise<string>;
    listVerbose?: () => Promise<string>;
    platform?: string;
    on?: boolean;
  } = {},
) {
  const state = { focused: false };
  const win = {
    isDestroyed: () => false,
    isFocused: () => state.focused,
    setAlwaysOnTop: vi.fn(),
  };
  const top = { get: () => opts.on ?? true, reassert: vi.fn() };
  const list = vi.fn(opts.list ?? (() => Promise.resolve(NONE)));
  const listVerbose = vi.fn(opts.listVerbose ?? (() => Promise.resolve('')));
  const guard = createSnipGuard(win, top, {
    list,
    listVerbose,
    platform: opts.platform ?? 'win32',
  });
  return { win, top, list, listVerbose, guard, state };
}

const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('hasSnippingProcess', () => {
  it('finds the tools case-insensitively and ignores garbage', () => {
    expect(hasSnippingProcess(SNIP)).toBe(true);
    expect(hasSnippingProcess('"snippingtool.exe","1"')).toBe(true);
    expect(hasSnippingProcess(NONE)).toBe(false);
    expect(hasSnippingProcess('\u0000garbage ,,, "')).toBe(false);
    expect(hasSnippingProcess(undefined)).toBe(false);
  });
});

describe('snip guard', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('no snipping tool: checks at most twice per blur, never lowers, reassert works as before', async () => {
    const { guard, list, win, top } = setup();
    guard.onBlur();
    guard.onBlur(); // debounced
    await tick(SNIP_CHECK_DELAY_MS * 4);
    expect(list).toHaveBeenCalledTimes(2);
    expect(win.setAlwaysOnTop).not.toHaveBeenCalled();
    guard.reassert();
    expect(top.reassert).toHaveBeenCalledTimes(1);
  });

  it('snipping tool found: lowers the window and stops reasserting', async () => {
    const { guard, win, top } = setup({ list: () => Promise.resolve(SNIP) });
    guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS);
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false);
    expect(guard.suspended()).toBe(true);
    guard.reassert();
    guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS * 3);
    expect(top.reassert).not.toHaveBeenCalled();
  });

  it('focus resumes always-on-top', async () => {
    const { guard, top } = setup({ list: () => Promise.resolve(SNIP) });
    guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS);
    guard.onFocus();
    expect(guard.suspended()).toBe(false);
    expect(top.reassert).toHaveBeenCalledTimes(1);
  });

  it('the safety timeout resumes once', async () => {
    const { guard, top } = setup({ list: () => Promise.resolve(SNIP) });
    guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS);
    await tick(SNIP_SUSPEND_TIMEOUT_MS);
    expect(guard.suspended()).toBe(false);
    expect(top.reassert).toHaveBeenCalledTimes(1);
  });

  it('a failing or garbage process list counts as not running', async () => {
    const failing = setup({ list: () => Promise.reject(new Error('boom')) });
    failing.guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS * 3);
    expect(failing.win.setAlwaysOnTop).not.toHaveBeenCalled();
    const garbage = setup({ list: () => Promise.resolve('???') });
    garbage.guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS * 3);
    expect(garbage.win.setAlwaysOnTop).not.toHaveBeenCalled();
  });

  it('never runs outside Windows or when always-on-top is off', async () => {
    const mac = setup({ platform: 'darwin' });
    mac.guard.onBlur();
    const off = setup({ on: false });
    off.guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS * 3);
    expect(mac.list).not.toHaveBeenCalled();
    expect(off.list).not.toHaveBeenCalled();
  });

  it('focus before the check cancels it; dispose clears timers', async () => {
    const a = setup();
    a.guard.onBlur();
    a.guard.onFocus();
    await tick(SNIP_CHECK_DELAY_MS * 3);
    expect(a.list).not.toHaveBeenCalled();
    const b = setup({ list: () => Promise.resolve(SNIP) });
    b.guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS);
    b.guard.dispose();
    await tick(SNIP_SUSPEND_TIMEOUT_MS);
    expect(b.top.reassert).not.toHaveBeenCalled();
  });
});

const APP_LISTED =
  '"System","4","Services","0","1 K"\r\n"SnippingTool.exe","12","Console","1","9 K"\r\n';
const verbose = (status: string, title: string) =>
  `"SnippingTool.exe","12","Console","1","9 K","${status}","PC\\me","0:00:01","${title}"\r\n`;

describe('snipping apps idling in the background', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('classifies the overlay host and the apps differently', () => {
    expect(snippingKind(SNIP)).toBe('overlay');
    expect(snippingKind(APP_LISTED)).toBe('app');
    expect(snippingKind(NONE)).toBeNull();
  });

  it('counts an app only with a visible window that is not suspended', () => {
    expect(hasVisibleSnippingWindow(verbose('Running', 'Snipping Tool'))).toBe(true);
    expect(hasVisibleSnippingWindow(verbose('Running', 'N/A'))).toBe(false);
    expect(hasVisibleSnippingWindow(verbose('Suspended', 'Snipping Tool'))).toBe(false);
    expect(hasVisibleSnippingWindow('garbage')).toBe(false);
  });

  it('keeps HostBridge on top when the app only idles in the background', async () => {
    const { guard, win, list, listVerbose } = setup({
      list: () => Promise.resolve(APP_LISTED),
      listVerbose: () => Promise.resolve(verbose('Running', 'N/A')),
    });
    guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS * 3);
    expect(listVerbose).toHaveBeenCalled();
    expect(list.mock.calls.length).toBeLessThanOrEqual(2);
    expect(win.setAlwaysOnTop).not.toHaveBeenCalled();
    expect(guard.suspended()).toBe(false);
  });

  it('steps aside when the app has a visible window', async () => {
    const { guard, win } = setup({
      list: () => Promise.resolve(APP_LISTED),
      listVerbose: () => Promise.resolve(verbose('Running', 'Snipping Tool')),
    });
    guard.onBlur();
    await tick(SNIP_CHECK_DELAY_MS + 50);
    expect(win.setAlwaysOnTop).toHaveBeenCalledWith(false);
    expect(guard.suspended()).toBe(true);
  });
});
