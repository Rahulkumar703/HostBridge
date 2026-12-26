import { getAlerts } from '../messaging/alertPrefs';

/**
 * The app's own sounds: a call that rings, and a connection that is lost or back. They are made
 * with the Web Audio API (no sound files), quiet, and only local: never sent into the call. Nothing
 * plays unless "App sounds" is on in Settings (off at first: the app stays unobtrusive, ADR-0029).
 */
type AudioContextCtor = new () => AudioContext;

function contextClass(): AudioContextCtor | null {
  const w = globalThis as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

let shared: AudioContext | null = null;

function beep(frequencies: number[], length = 0.16): void {
  if (!getAlerts().sounds) return;
  try {
    const Ctor = contextClass();
    if (!Ctor) return;
    shared ??= new Ctor();
    const ctx = shared;
    if (ctx.state === 'suspended') void ctx.resume();
    const start = ctx.currentTime;
    frequencies.forEach((frequency, index) => {
      const at = start + index * (length + 0.02);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      // Fade in and out so there is no click, and keep it quiet.
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.08, at + 0.03);
      gain.gain.setValueAtTime(0.08, at + length - 0.03);
      gain.gain.linearRampToValueAtTime(0, at + length);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + length + 0.02);
    });
  } catch {
    // no sound is better than a broken call
  }
}

/** Repeated while someone is calling you. */
export const playRinging = (): void => beep([659, 784, 659, 784]);
/** Repeated while you wait for the person you called. */
export const playCalling = (): void => beep([440], 0.9);
/** Once when someone calls while you are in a call. */
export const playCallWaiting = (): void => beep([659, 784]);
/** Repeated while this person is trying to reconnect. */
export const playReconnecting = (): void => beep([523, 392]);
/** Once when someone else in the call loses their connection. */
export const playPeerLost = (): void => beep([392]);
/** Once when the connection is back. */
export const playReconnected = (): void => beep([392, 523]);

export const RECONNECT_TONE_INTERVAL_MS = 2500;
export const RING_INTERVAL_MS = 3000;
