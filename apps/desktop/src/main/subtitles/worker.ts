// Entry of the subtitle utility process (ADR-0016). Runs sherpa-onnx; no network, no files
// except the model files whose paths main sends after checking them (and the bpe.vocab it derives
// from tokens.txt next to them).
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  buildOfflineRecognizerConfig,
  buildVadConfig,
  tokensToBpeVocab,
  VAD_BUFFER_S,
} from './recognizer-config';
import {
  SubtitleEngine,
  type OfflineRecognizerLike,
  type VadLike,
  type EngineOptions,
} from './engine';
import { createTermCorrector, termsToHotwords } from './term-correction';

const KEYS = ['encoder', 'decoder', 'joiner', 'tokens', 'vad'] as const;
type Paths = Record<(typeof KEYS)[number], string>;

interface Init extends Paths {
  numThreads: number;
  userTerms: string[];
}

function parseTerms(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === 'string') : [];
}

function parseInit(data: unknown): Init | null {
  const d = data as Record<string, unknown> | null;
  if (!d || d['type'] !== 'init') return null;
  const out: Record<string, string> = {};
  for (const key of KEYS) {
    const v = d[key];
    if (typeof v !== 'string' || v.length === 0) return null;
    out[key] = v;
  }
  const threads = d['numThreads'];
  if (typeof threads !== 'number' || ![1, 2, 3, 4].includes(threads)) return null;
  return { ...(out as Paths), numThreads: threads, userTerms: parseTerms(d['userTerms']) };
}

/** Writes bpe.vocab (needed for hotwords) next to tokens.txt if it is not there yet. */
function ensureBpeVocab(tokensPath: string): string {
  const target = join(dirname(tokensPath), 'bpe.vocab');
  if (!existsSync(target)) {
    const temp = `${target}.${process.pid}.tmp`;
    writeFileSync(temp, tokensToBpeVocab(readFileSync(tokensPath, 'utf8')), 'utf8');
    renameSync(temp, target);
  }
  return target;
}

const parentPort = process.parentPort;

function termsFor(userTerms: string[]): {
  hotwords: string[];
  corrector: { correct(text: string): string };
} {
  return { hotwords: termsToHotwords(userTerms), corrector: createTermCorrector(userTerms) };
}

let engine: SubtitleEngine | null = null;

parentPort.on('message', (event) => {
  const data = event.data as { type?: unknown; userTerms?: unknown } | null;
  if (data && data.type === 'terms') {
    // New terms apply from the next phrase.
    const { hotwords, corrector } = termsFor(parseTerms(data.userTerms));
    engine?.setTerms(hotwords, corrector);
    return;
  }
  if (engine) return; // one init only
  const init = parseInit(event.data);
  const port = event.ports[0];
  if (!init || !port) {
    parentPort.postMessage({ type: 'error', message: 'Bad start message' });
    return;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const sherpa = require('sherpa-onnx-node') as {
      OfflineRecognizer: new (config: unknown) => OfflineRecognizerLike;
      Vad: new (config: unknown, bufferSizeInSeconds: number) => VadLike;
    };
    const bpeVocab = ensureBpeVocab(init.tokens);
    const recognizer = new sherpa.OfflineRecognizer(
      buildOfflineRecognizerConfig({ ...init, bpeVocab }, init.numThreads),
    );
    const vadConfig = buildVadConfig(init.vad);
    const { hotwords, corrector } = termsFor(init.userTerms);
    const options: EngineOptions = {
      recognizer,
      createVad: () => new sherpa.Vad(vadConfig, VAD_BUFFER_S),
      emit: (text) => port.postMessage({ type: 'text', ...text }),
      onListening: (e) => port.postMessage(e),
      onDiag: (kind, count, detail) =>
        parentPort.postMessage({
          type: 'log',
          message: `subtitles ${kind} x${count}${detail ? ` (${detail})` : ''}`,
        }),
      hotwords,
      corrector,
    };
    engine = new SubtitleEngine(options);
    const running = engine;
    port.on('message', (e) => {
      try {
        running.push(e.data);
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
