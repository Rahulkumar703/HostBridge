// Entry of the subtitle utility process (ADR-0016). Runs sherpa-onnx; no network, no files
// except the model files whose paths main sends after checking them.
import { SubtitleEngine, type RecognizerLike, type RecognizerStreamLike } from './engine';

const INIT_KEYS = ['encoder', 'decoder', 'joiner', 'tokens'] as const;

function parseInit(data: unknown): Record<(typeof INIT_KEYS)[number], string> | null {
  const d = data as Record<string, unknown> | null;
  if (!d || d['type'] !== 'init') return null;
  const out: Record<string, string> = {};
  for (const key of INIT_KEYS) {
    const v = d[key];
    if (typeof v !== 'string' || v.length === 0) return null;
    out[key] = v;
  }
  return out as Record<(typeof INIT_KEYS)[number], string>;
}

const parentPort = process.parentPort;

parentPort.once('message', (event) => {
  const init = parseInit(event.data);
  const port = event.ports[0];
  if (!init || !port) {
    parentPort.postMessage({ type: 'error', message: 'Bad start message' });
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sherpa = require('sherpa-onnx-node') as {
      OnlineRecognizer: new (config: unknown) => RecognizerLike<RecognizerStreamLike>;
    };
    const recognizer = new sherpa.OnlineRecognizer({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer: {
          encoder: init.encoder,
          decoder: init.decoder,
          joiner: init.joiner,
        },
        tokens: init.tokens,
        numThreads: 1,
        provider: 'cpu',
        debug: 0,
      },
      decodingMethod: 'greedy_search',
      enableEndpoint: 1,
      rule1MinTrailingSilence: 2.4,
      rule2MinTrailingSilence: 0.8,
      rule3MinUtteranceLength: 20,
    });
    const engine = new SubtitleEngine(recognizer, (text) =>
      port.postMessage({ type: 'text', ...text }),
    );
    port.on('message', (e) => {
      try {
        engine.push(e.data);
      } catch (error) {
        parentPort.postMessage({ type: 'error', message: String(error).slice(0, 200) });
      }
    });
    port.start();
    parentPort.postMessage({ type: 'ready' });
  } catch (error) {
    parentPort.postMessage({ type: 'error', message: String(error).slice(0, 200) });
  }
});
