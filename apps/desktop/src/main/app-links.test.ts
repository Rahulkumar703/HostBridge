import { generateRoomCode } from '@hostbridge/shared';
import { describe, expect, it, vi } from 'vitest';
import { createAppLinkService, findJoinCode } from './app-links';

const code = generateRoomCode();
const link = `hostbridge://join/${code}`;

describe('findJoinCode', () => {
  it('finds the link among other arguments', () => {
    expect(findJoinCode(['C:\\app\\HostBridge.exe', '--flag', link])).toBe(code);
  });
  it('ignores a command line without a valid link', () => {
    expect(findJoinCode(['HostBridge.exe'])).toBeNull();
    expect(findJoinCode(['HostBridge.exe', 'hostbridge://join/nope'])).toBeNull();
    expect(findJoinCode(['HostBridge.exe', 'hostbridge://share/' + code])).toBeNull();
  });
});

describe('app link service', () => {
  it('holds a link that arrives before the UI asks, and hands it over once', () => {
    const send = vi.fn();
    const service = createAppLinkService(send);
    service.handleArgv(['x', link]);
    expect(send).not.toHaveBeenCalled();
    expect(service.takePending()).toBe(code);
    expect(service.takePending()).toBeNull();
  });

  it('sends links live once the UI has asked', () => {
    const send = vi.fn();
    const service = createAppLinkService(send);
    service.takePending();
    service.handleArgv(['x', link]);
    expect(send).toHaveBeenCalledWith(code);
  });

  it('does nothing for a command line with no link', () => {
    const send = vi.fn();
    const service = createAppLinkService(send);
    service.takePending();
    service.handleArgv(['x', '--y']);
    expect(send).not.toHaveBeenCalled();
  });
});
