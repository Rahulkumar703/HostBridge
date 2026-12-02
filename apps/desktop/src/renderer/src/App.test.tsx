// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { HostBridgeApi } from '@hostbridge/shared';
import App from './App';

function setBridge(api: HostBridgeApi): void {
  Object.defineProperty(window, 'hostbridge', { value: api, configurable: true });
}

afterEach(() => {
  cleanup();
});

describe('App', () => {
  it('shows app information from the preload bridge', async () => {
    setBridge({
      getAppInfo: async () => ({
        name: 'HostBridge',
        version: '1.2.3',
        platform: 'win32',
        contentProtection: true,
      }),
    });
    render(<App />);
    expect(await screen.findByText('1.2.3')).toBeTruthy();
    expect(screen.getByText('win32')).toBeTruthy();
    expect(screen.getByText('On')).toBeTruthy();
  });

  it('shows a clear message when app information cannot be read', async () => {
    setBridge({
      getAppInfo: async () => {
        throw new Error('boom');
      },
    });
    render(<App />);
    expect(await screen.findByRole('alert')).toBeTruthy();
  });
});
