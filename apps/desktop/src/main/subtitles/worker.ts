// Entry of the subtitle utility process (ADR-0016, ADR-0018). Local engine: sherpa-onnx, no
// network, no files except the model files whose paths main sends after checking them (and the
// bpe.vocab it derives from tokens.txt next to them). Cloud engine (only when the user chose it):
// AssemblyAI over a WebSocket with a short-lived token main hands over; API keys never get here.
import type { MessagePortMain } from 'electron';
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
import { CloudEngine, type CloudSocket, type TokenResult } from './cloud-engine';
import { createTermCorrector, termsToHotwords } from './term-correction';

const KEYS = ['encoder', 'decoder', 'joiner', 'tokens', 'vad'] as const;
type Paths = Record<(typeof KEYS)[number], string>;

interface Init {
  /** Local model files; absent when the user chose cloud and the model is not installed. */
  local: (Paths & { numThreads: number }) | null;
  cloud: { model: string; languages: string[] } | null;
  userTerms: string[];
}

function parseTerms(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((t): t is string => typeof t === 'string') : [];
}

function parseLocal(d: Record<string, unknown>): Init['local'] {
  const out: Record<string, string> = {};
  for (const key of KEYS) {
    const v = d[key];
    if (typeof v !== 'string' || v.length === 0) return null;
    out[key] = v;
  }
  const threads = d['numThreads'];
  if (typeof threads !== 'number' || ![1, 2, 3, 4].includes(threads)) return null;
  return { ...(out as Paths), numThreads: threads };
}

function parseInit(data: unknown): Init | null {
  const d = data as Record<string, unknown> | null;
  if (!d || d['type'] !== 'init') return null;
  const local = d['encoder'] === undefined ? null : parseLocal(d);
  if (d['encoder'] !== undefined && !local) return null;
  const c = d['cloud'] as { model?: unknown; languages?: unknown } | null | undefined;
  const cloud =
    c && typeof c.model === 'string' && /^[a-z0-9-]{1,40}$/.test(c.model)
      ? { model: c.model, languages: parseTerms(c.languages).slice(0, 4) }
      : null;
  if (!local && !cloud) return null;
  return { local, cloud, userTerms: parseTerms(d['userTerms']) };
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

interface Active {
  push(message: unknown): boolean;
  dispose(): void;
}

let local: SubtitleEngine | null = null;
let cloud: CloudEngine | null = null;
let active: Active | null = null;
let started = false;

function createLocal(init: NonNullable<Init['local']>, userTerms: string[], port: MessagePortMain) {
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
  const { hotwords, corrector } = termsFor(userTerms);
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
  return new SubtitleEngine(options);
}

let nextReq = 1;
const waiting = new Map<number, (result: TokenResult) => void>();

/** Asks main for a temporary token; main picks the key and keeps the secret. */
function requestToken(): Promise<TokenResult> {
  const reqId = nextReq++;
  return new Promise<TokenResult>((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(reqId);
      resolve('later');
    }, 15_000);
    waiting.set(reqId, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
    parentPort.postMessage({ type: 'need-token', reqId });
  });
}

function createCloud(
  init: NonNullable<Init['cloud']>,
  userTerms: string[],
  port: MessagePortMain,
  onUnavailable: () => void,
): CloudEngine {
  return new CloudEngine({
    connect: (url) => new WebSocket(url) as unknown as CloudSocket,
    getToken: requestToken,
    emit: (text) => port.postMessage({ type: 'text', ...text }),
    onListening: (e) => port.postMessage(e),
    onUsage: (keyId, audioSeconds, billedSeconds) =>
      parentPort.postMessage({ type: 'usage', keyId, audioSeconds, billedSeconds }),
    onFailure: (keyId, failure) => parentPort.postMessage({ type: 'key-failure', keyId, failure }),
    onUnavailable,
    onDiag: (message) => parentPort.postMessage({ type: 'log', message }),
    corrector: termsFor(userTerms).corrector,
    model: init.model,
    languages: init.languages,
  });
}

parentPort.on('message', (event) => {
  const data = event.data as {
    type?: unknown;
    userTerms?: unknown;
    reqId?: unknown;
    result?: unknown;
    token?: unknown;
    keyId?: unknown;
  } | null;
  if (data && data.type === 'terms') {
    // New terms apply from the next phrase.
    const { hotwords, corrector } = termsFor(parseTerms(data.userTerms));
    local?.setTerms(hotwords, corrector);
    cloud?.setCorrector(corrector);
    return;
  }
  if (data && data.type === 'token' && typeof data.reqId === 'number') {
    const done = waiting.get(data.reqId);
    waiting.delete(data.reqId);
    if (!done) return;
    if (data.result === 'ok' && typeof data.token === 'string' && typeof data.keyId === 'string') {
      done({ token: data.token, keyId: data.keyId });
    } else {
      done(data.result === 'none' ? null : 'later');
    }
    return;
  }
  if (started) return; // one init only
  const init = parseInit(event.data);
  const port = event.ports[0];
  if (!init || !port) {
    parentPort.postMessage({ type: 'error', message: 'Bad start message' });
    return;
  }
  started = true;
  try {
    const fallback = (): void => {
      // Every cloud key is used up (or refused): continue on this PC if the model is installed.
      cloud?.dispose();
      cloud = null;
      if (!init.local) {
        active = null;
        parentPort.postMessage({ type: 'error', message: 'cloud-unavailable-no-local' });
        return;
      }
      try {
        local = createLocal(init.local, init.userTerms, port);
        active = local;
        parentPort.postMessage({ type: 'fallback', engine: 'local' });
      } catch (error) {
        parentPort.postMessage({ type: 'error', message: String(error).slice(0, 200) });
      }
    };
    if (init.cloud) {
      cloud = createCloud(init.cloud, init.userTerms, port, fallback);
      active = cloud;
    } else if (init.local) {
      local = createLocal(init.local, init.userTerms, port);
      active = local;
    }
    port.on('message', (e) => {
      try {
        active?.push(e.data);
      } catch (error) {
        parentPort.postMessage({ type: 'error', message: String(error).slice(0, 200) });
      }
    });
    port.start();
    parentPort.postMessage({ type: 'ready', engine: init.cloud ? 'cloud' : 'local' });
  } catch (error) {
    parentPort.postMessage({ type: 'error', message: String(error).slice(0, 200) });
  }
});
