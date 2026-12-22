import { describe, expect, it } from 'vitest';
import appJson from '../app.json';
import pkg from '../package.json';

describe('release numbers', () => {
  it('app.json and package.json have the same version, and versionCode follows it', () => {
    const app = appJson.expo;
    expect(app.version).toBe(pkg.version);
    const [major, minor, patch] = app.version.split('.').map(Number) as [number, number, number];
    // Android only installs a higher versionCode: major*10000 + minor*100 + patch.
    expect(app.android.versionCode).toBe(major * 10000 + minor * 100 + patch);
  });
});
