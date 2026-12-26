import { describe, expect, it } from 'vitest';
import { allowPermission, INPUT_WINDOW_MS, type PermissionFacts } from './permissions';

const good: PermissionFacts = {
  permission: 'clipboard-sanitized-write',
  visible: true,
  ownContents: true,
  isMainFrame: true,
  requestingUrl: 'https://chatgpt.com/c/1',
  allowLocalHttp: false,
  focused: true,
  inputAt: 1000,
  now: 1000 + INPUT_WINDOW_MS,
};

describe('allowPermission', () => {
  it('allows a clipboard write right after real input', () => {
    expect(allowPermission(good)).toBe(true);
  });

  it.each<Partial<PermissionFacts>>([
    { permission: 'clipboard-read' },
    { permission: 'media' },
    { visible: false },
    { ownContents: false },
    { isMainFrame: false },
    { requestingUrl: 'http://example.com/' },
    { requestingUrl: 'http://127.0.0.1:80/' },
    { requestingUrl: undefined },
    { focused: false },
    { inputAt: null },
    { now: 1001 + INPUT_WINDOW_MS },
    { now: 999 },
  ])('refuses %o', (change) => {
    expect(allowPermission({ ...good, ...change })).toBe(false);
  });

  it('allows full screen right after real input, from a sub-frame too', () => {
    const full = { ...good, permission: 'fullscreen' };
    expect(allowPermission(full)).toBe(true);
    expect(allowPermission({ ...full, isMainFrame: false })).toBe(true);
    for (const change of [
      { visible: false },
      { ownContents: false },
      { focused: false },
      { inputAt: null },
      { now: 1001 + INPUT_WINDOW_MS },
      { requestingUrl: 'http://example.com/' },
    ]) {
      expect(allowPermission({ ...full, ...change })).toBe(false);
    }
  });

  it('allows local http only for the test home page', () => {
    const local = { ...good, allowLocalHttp: true };
    expect(allowPermission({ ...local, requestingUrl: 'http://127.0.0.1:5000/' })).toBe(true);
    expect(allowPermission({ ...local, requestingUrl: 'http://localhost:5000/' })).toBe(false);
  });
});
