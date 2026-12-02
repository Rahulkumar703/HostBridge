import { describe, expect, it } from 'vitest';
import { appInfoSchema, IPC } from './ipc';

describe('ipc contracts', () => {
  it('uses domain:action channel names', () => {
    for (const channel of Object.values(IPC)) {
      expect(channel).toMatch(/^[a-z]+:[a-zA-Z]+$/);
    }
  });

  it('accepts a valid app info payload', () => {
    const result = appInfoSchema.safeParse({
      name: 'HostBridge',
      version: '0.0.0',
      platform: 'win32',
      contentProtection: true,
    });
    expect(result.success).toBe(true);
  });

  it('rejects an invalid app info payload', () => {
    expect(appInfoSchema.safeParse({ name: 'HostBridge' }).success).toBe(false);
    expect(appInfoSchema.safeParse(null).success).toBe(false);
  });
});
