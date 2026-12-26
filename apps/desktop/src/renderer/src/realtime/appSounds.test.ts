// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetAlertsForTests, setAlerts } from '../messaging/alertPrefs';
import { playReconnecting, playRinging } from './appSounds';

const created = vi.fn();
class FakeContext {
  state = 'running';
  currentTime = 0;
  destination = {};
  createOscillator() {
    created();
    const node = { frequency: {}, connect: (next: unknown) => next, start: vi.fn(), stop: vi.fn() };
    return node;
  }
  createGain() {
    const gain = { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() };
    return { gain, connect: vi.fn() };
  }
}

afterEach(() => {
  resetAlertsForTests();
  vi.unstubAllGlobals();
});

describe('app sounds', () => {
  it('are silent until "App sounds" is on, for calls and the connection alike', () => {
    vi.stubGlobal('AudioContext', FakeContext);
    playRinging();
    playReconnecting();
    expect(created).not.toHaveBeenCalled();
    setAlerts({ sounds: true });
    playReconnecting();
    expect(created).toHaveBeenCalledTimes(2);
    playRinging();
    expect(created).toHaveBeenCalledTimes(6);
  });
});
