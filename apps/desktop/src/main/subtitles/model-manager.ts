import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';

/**
 * English streaming model, int8 (ADR-0016). Source: Hugging Face repository
 * csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26 at the fixed commit below, so the
 * files cannot change under us. The SHA-256 values were computed by us from the files at this
 * commit (2026-12-06) and match the Git LFS hashes Hugging Face lists for the three .onnx files.
 */
export const MODEL_REVISION = '672fbf1b30579d6585301139bb363f42a0ad4a24';
export const MODEL_BASE_URL = `https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-en-2023-06-26/resolve/${MODEL_REVISION}/`;

export interface ModelFile {
  /** File name in the repository and in our model folder. */
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}

export const MODEL_FILES: readonly ModelFile[] = [
  {
    name: 'encoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx',
    size: 71_083_163,
    sha256: '563fde436d16cf7607cf408cd6b30909819d03162652ef389c2450ced3f45ac1',
  },
  {
    name: 'decoder-epoch-99-avg-1-chunk-16-left-128.int8.onnx',
    size: 1_307_236,
    sha256: '98da299f471e38bb4e1a8df579b8cc9122d6039576a77e357b3c60f17dd83b02',
  },
  {
    name: 'joiner-epoch-99-avg-1-chunk-16-left-128.int8.onnx',
    size: 259_335,
    sha256: 'd944208d660d67c8d72cd2acaeac971fa5ceb8c80e76c1968148846fedd6e297',
  },
  {
    name: 'tokens.txt',
    size: 5_048,
    sha256: '49e3c2646595fd907228b3c6787069658f67b17377c60aeb8619c4551b2316fb',
  },
];

export class ModelError extends Error {}

export type FetchFn = (url: string, init?: { signal?: AbortSignal }) => Promise<Response>;

export interface ModelManagerOptions {
  /** Folder under userData where the files are kept. */
  dir: string;
  fetchFn: FetchFn;
  files?: readonly ModelFile[];
  baseUrl?: string;
  /** Abort a download that receives no data for this long (ms). Default 30 s. */
  stallTimeoutMs?: number;
}

export interface ModelManager {
  readonly dir: string;
  /** True if every file exists with the right size and SHA-256. */
  isReady(): Promise<boolean>;
  /** Downloads what is missing or wrong. `onProgress` gets 0 to 100 over all files. */
  ensure(onProgress: (percent: number) => void, signal?: AbortSignal): Promise<void>;
  /** Full path of a model file (only names from the pinned list). */
  pathOf(name: string): string;
}

export async function sha256OfFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export function createModelManager(options: ModelManagerOptions): ModelManager {
  const files = options.files ?? MODEL_FILES;
  const baseUrl = options.baseUrl ?? MODEL_BASE_URL;
  const stallMs = options.stallTimeoutMs ?? 30_000;
  const pathOf = (name: string): string => {
    if (!files.some((f) => f.name === name)) throw new ModelError('Unknown model file');
    return join(options.dir, name);
  };

  async function fileOk(file: ModelFile): Promise<boolean> {
    try {
      const path = pathOf(file.name);
      if ((await stat(path)).size !== file.size) return false;
      return (await sha256OfFile(path)) === file.sha256;
    } catch {
      return false;
    }
  }

  async function download(
    file: ModelFile,
    onBytes: (n: number) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    const url = new URL(file.name, baseUrl);
    if (url.protocol !== 'https:') throw new ModelError('Model download must use https');
    // One signal per attempt: the caller's stop, or a stall (no bytes for stallMs).
    const stall = new AbortController();
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    const arm = (): void => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => stall.abort(new ModelError('Model download stalled')), stallMs);
    };
    arm();
    const attemptSignal = signal ? AbortSignal.any([signal, stall.signal]) : stall.signal;
    try {
      await downloadAttempt(file, url, onBytes, attemptSignal, arm);
    } finally {
      clearTimeout(stallTimer);
    }
  }

  async function downloadAttempt(
    file: ModelFile,
    url: URL,
    onBytes: (n: number) => void,
    signal: AbortSignal,
    arm: () => void,
  ): Promise<void> {
    const response = await options.fetchFn(url.toString(), { signal });
    if (!response.ok || !response.body) {
      throw new ModelError(`Model download failed (HTTP ${response.status})`);
    }
    const final = response.url ? new URL(response.url) : url;
    if (final.protocol !== 'https:') throw new ModelError('Model download left https');
    const finalPath = pathOf(file.name);
    const temp = `${finalPath}.${randomUUID()}.part`;
    const hash = createHash('sha256');
    let received = 0;
    const meter = new Transform({
      transform(chunk: Buffer, _enc, cb) {
        received += chunk.length;
        if (received > file.size) {
          cb(new ModelError('Model file is larger than expected'));
          return;
        }
        hash.update(chunk);
        arm();
        onBytes(chunk.length);
        cb(null, chunk);
      },
    });
    try {
      await pipeline(
        Readable.fromWeb(response.body as unknown as WebReadableStream),
        meter,
        createWriteStream(temp),
        { signal },
      );
      if (received !== file.size || hash.digest('hex') !== file.sha256) {
        throw new ModelError(`Model file failed the integrity check: ${file.name}`);
      }
      await rename(temp, finalPath);
    } catch (error) {
      await rm(temp, { force: true });
      throw error;
    }
  }

  return {
    dir: options.dir,
    pathOf,
    async isReady() {
      for (const file of files) if (!(await fileOk(file))) return false;
      return true;
    },
    async ensure(onProgress, signal) {
      await mkdir(options.dir, { recursive: true });
      const missing: ModelFile[] = [];
      for (const file of files) if (!(await fileOk(file))) missing.push(file);
      const total = missing.reduce((sum, f) => sum + f.size, 0);
      let done = 0;
      let lastPercent = -1;
      const report = (): void => {
        const percent = total === 0 ? 100 : Math.min(100, Math.floor((done / total) * 100));
        if (percent !== lastPercent) {
          lastPercent = percent;
          onProgress(percent);
        }
      };
      report();
      for (const file of missing) {
        await download(
          file,
          (n) => {
            done += n;
            report();
          },
          signal,
        );
      }
    },
  };
}
