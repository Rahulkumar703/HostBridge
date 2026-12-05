// Runs in the audio thread. The AudioContext is created at 16 kHz, so the browser has already
// resampled; this only mixes to mono, converts to 16-bit and sends 100 ms (1600 samples) chunks.
const CHUNK = 1600;

class PcmChunker extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Int16Array(CHUNK);
    this.filled = 0;
  }

  process(inputs) {
    const channels = inputs[0];
    if (!channels || channels.length === 0) return true;
    const frames = channels[0].length;
    for (let i = 0; i < frames; i += 1) {
      let sum = 0;
      for (let c = 0; c < channels.length; c += 1) sum += channels[c][i];
      const mono = Math.max(-1, Math.min(1, sum / channels.length));
      this.buffer[this.filled] = mono < 0 ? mono * 0x8000 : mono * 0x7fff;
      this.filled += 1;
      if (this.filled === CHUNK) {
        const out = this.buffer;
        this.port.postMessage(out.buffer, [out.buffer]);
        this.buffer = new Int16Array(CHUNK);
        this.filled = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm-chunker', PcmChunker);
