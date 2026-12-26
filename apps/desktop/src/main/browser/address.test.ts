import { describe, expect, it } from 'vitest';
import { isWebUrl, parseAddress, resolveHomeUrl } from './address';

const search = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;

describe('parseAddress', () => {
  it.each([
    ['https://example.com/a?b=1', 'https://example.com/a?b=1'],
    ['HTTP://example.com', 'HTTP://example.com'],
    ['  example.com/path  ', 'https://example.com/path'],
    ['example.com:8443', 'https://example.com:8443'],
    ['sub.example.co.uk/x#y', 'https://sub.example.co.uk/x#y'],
    ['localhost', 'http://localhost'],
    ['localhost:3000', 'http://localhost:3000'],
    ['LOCALHOST:3000/a', 'http://LOCALHOST:3000/a'],
    ['127.0.0.1', 'http://127.0.0.1'],
    ['192.168.1.5:8080/x', 'http://192.168.1.5:8080/x'],
    ['intranet:8080', 'https://intranet:8080'],
  ])('opens %s', (typed, url) => {
    expect(parseAddress(typed)).toEqual({ url });
  });

  it.each([
    'javascript:alert(1)',
    'JavaScript: alert(1)',
    'file:///C:/Windows/win.ini',
    'data:text/html,<p>x</p>',
    'app://hostbridge/',
    'hostbridge://join/ABC',
    'about:blank',
    'chrome://gpu',
    'mailto:a@example.com',
    'ms-settings:privacy',
    'C:\\Windows',
    'http://',
    '   ',
  ])('refuses %s', (typed) => {
    expect(parseAddress(typed)).toBeNull();
  });

  it.each([
    'what is an ip',
    'weather',
    '3.14',
    'user@example.com',
    'example.com is down',
    'error: cannot find module',
    '999.999.999.999',
  ])('searches for %s', (typed) => {
    expect(parseAddress(typed)).toEqual({ url: search(typed) });
  });
});

describe('isWebUrl', () => {
  it('is true only for http and https', () => {
    expect(isWebUrl('http://a.b/')).toBe(true);
    expect(isWebUrl('https://a.b/')).toBe(true);
    for (const url of ['file:///c:/x', 'app://hostbridge/', 'about:blank', 'nope', '']) {
      expect(isWebUrl(url)).toBe(false);
    }
  });
});

describe('resolveHomeUrl', () => {
  it('can be replaced only when not packaged, and only by a web address', () => {
    expect(resolveHomeUrl(false, 'http://127.0.0.1:1/')).toBe('http://127.0.0.1:1/');
    expect(resolveHomeUrl(true, 'http://127.0.0.1:1/')).toBeNull();
    expect(resolveHomeUrl(false, 'file:///x')).toBeNull();
    expect(resolveHomeUrl(false, undefined)).toBeNull();
  });
});
