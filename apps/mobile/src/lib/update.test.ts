import { describe, expect, it } from 'vitest';
import { findUpdate, isNewer, parseVersion } from './update';

const dl = (tag: string, name: string) =>
  `https://github.com/Rahulkumar703/HostBridge/releases/download/${tag}/${name}`;
const release = (version: string, extra: object = {}) => ({
  tag_name: `mobile-v${version}`,
  draft: false,
  assets: [
    {
      name: `HostBridge-${version}.apk`,
      size: 1000,
      browser_download_url: dl(`mobile-v${version}`, `HostBridge-${version}.apk`),
    },
  ],
  ...extra,
});

describe('update', () => {
  it('compares versions numerically', () => {
    expect(isNewer('0.10.0', '0.9.0')).toBe(true);
    expect(isNewer('0.1.0', '0.1.0')).toBe(false);
    expect(isNewer('1.0.0', '0.9.9')).toBe(true);
    expect(isNewer('x', '0.1.0')).toBe(false);
    expect(parseVersion('1.2')).toBeNull();
  });

  it('picks the newest mobile release with an APK', () => {
    const found = findUpdate([release('0.2.0'), release('0.3.0'), release('0.1.0')], '0.1.0');
    expect(found?.version).toBe('0.3.0');
  });

  it('ignores desktop tags, drafts, and releases without the APK', () => {
    const desktop = { tag_name: 'v9.0.0', draft: false, assets: [] };
    expect(findUpdate([desktop, release('0.2.0', { draft: true })], '0.1.0')).toBeNull();
    expect(findUpdate([release('0.2.0', { assets: [] })], '0.1.0')).toBeNull();
  });

  it('refuses a download link outside this project', () => {
    const evil = release('0.2.0', {
      assets: [
        { name: 'HostBridge-0.2.0.apk', size: 1, browser_download_url: 'https://evil.com/a.apk' },
      ],
    });
    expect(findUpdate([evil], '0.1.0')).toBeNull();
    expect(findUpdate('garbage', '0.1.0')).toBeNull();
  });
});
