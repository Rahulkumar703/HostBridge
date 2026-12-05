/**
 * A soft two-note beep for "connection lost". It is made with the Web Audio API (no sound file),
 * quiet, and only local: it is never sent into the call.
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

function beep(frequencies: number[]): void {
  try {
    const Ctor = contextClass();
    if (!Ctor) return;
    shared ??= new Ctor();
    const ctx = shared;
    if (ctx.state === 'suspended') void ctx.resume();
    const start = ctx.currentTime;
    frequencies.forEach((frequency, index) => {
      const at = start + index * 0.18;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = frequency;
      // Fade in and out so there is no click, and keep it quiet.
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.08, at + 0.03);
      gain.gain.linearRampToValueAtTime(0, at + 0.16);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.18);
    });
  } catch {
    // no sound is better than a broken call
  }
}

/** Repeated while this person is trying to reconnect. */
export const playReconnecting = (): void => beep([523, 392]);
/** Once when someone else in the call loses their connection. */
export const playPeerLost = (): void => beep([392]);
/** Once when the connection is back. */
export const playReconnected = (): void => beep([392, 523]);

export const RECONNECT_TONE_INTERVAL_MS = 2500;
