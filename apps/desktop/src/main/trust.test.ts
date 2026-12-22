import { describe, expect, it } from 'vitest';
import { getDevUrl, isAllowedPermission, isTrustedSender, isTrustedUrl } from './trust';

const DEV = 'http://localhost:5173';

describe('isTrustedUrl', () => {
  it('trusts the packaged app origin', () => {
    expect(isTrustedUrl('app://hostbridge/')).toBe(true);
    expect(isTrustedUrl('app://hostbridge/assets/index.js')).toBe(true);
  });

  it.each([
    'app://evil/',
    'app://hostbridge.evil.com/',
    'https://hostbridge/',
    'file:///C:/index.html',
    'about:blank',
    'null',
    '',
    'not a url',
  ])('rejects %s', (url) => {
    expect(isTrustedUrl(url)).toBe(false);
  });

  it('trusts the dev server only when a dev URL is given', () => {
    expect(isTrustedUrl(`${DEV}/index.html`, DEV)).toBe(true);
    expect(isTrustedUrl(`${DEV}/index.html`)).toBe(false);
  });

  it('does not trust other hosts or ports next to the dev server', () => {
    expect(isTrustedUrl('http://localhost:5174/', DEV)).toBe(false);
    expect(isTrustedUrl('http://evil.com:5173/', DEV)).toBe(false);
    expect(isTrustedUrl('https://localhost:5173/', DEV)).toBe(false);
  });
});

describe('isAllowedPermission', () => {
  it('allows only media and display-capture for the app origin', () => {
    expect(isAllowedPermission('media', 'app://hostbridge/')).toBe(true);
    expect(isAllowedPermission('display-capture', 'app://hostbridge/')).toBe(true);
  });

  it.each(['geolocation', 'notifications', 'clipboard-read', 'midi', 'openExternal', ''])(
    'denies %s',
    (permission) => {
      expect(isAllowedPermission(permission, 'app://hostbridge/')).toBe(false);
    },
  );

  it('allows notifications only for the app origin and only when the setting is on (ADR-0029)', () => {
    expect(isAllowedPermission('notifications', 'app://hostbridge/', undefined, true)).toBe(true);
    expect(isAllowedPermission('notifications', 'app://hostbridge/', undefined, false)).toBe(false);
    expect(isAllowedPermission('notifications', 'app://hostbridge/')).toBe(false);
    expect(isAllowedPermission('notifications', 'https://evil.example/', undefined, true)).toBe(
      false,
    );
    expect(isAllowedPermission('notifications', `${DEV}/`, undefined, true)).toBe(false);
  });

  it.each(['geolocation', 'clipboard-read', 'midi', 'openExternal', 'notification', ''])(
    'still denies %s even with notifications on',
    (permission) => {
      expect(isAllowedPermission(permission, 'app://hostbridge/', undefined, true)).toBe(false);
    },
  );

  it('denies media for any other origin', () => {
    expect(isAllowedPermission('media', 'https://example.com/')).toBe(false);
  });
});

describe('isTrustedSender', () => {
  const good = { sameWebContents: true, isMainFrame: true, origin: 'app://hostbridge' };

  it('accepts the main frame of the app window', () => {
    expect(isTrustedSender(good)).toBe(true);
  });

  it('rejects other web contents, sub frames, missing and foreign origins', () => {
    expect(isTrustedSender({ ...good, sameWebContents: false })).toBe(false);
    expect(isTrustedSender({ ...good, isMainFrame: false })).toBe(false);
    expect(isTrustedSender({ ...good, origin: null })).toBe(false);
    expect(isTrustedSender({ ...good, origin: 'https://evil.example' })).toBe(false);
  });
});

describe('getDevUrl', () => {
  it('returns the dev URL only when not packaged', () => {
    const env = { ELECTRON_RENDERER_URL: DEV };
    expect(getDevUrl(false, env)).toBe(DEV);
    expect(getDevUrl(true, env)).toBeUndefined();
    expect(getDevUrl(false, {})).toBeUndefined();
  });
});
