import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createModelManager as create,
  type ModelFile,
  type ModelManagerOptions,
} from './model-manager';

const createModelManager = (
  o: Partial<ModelManagerOptions> & Pick<ModelManagerOptions, 'dir' | 'fetchFn'>,
) => create({ files, baseUrl: 'https://example.com/m/', modelName: 't', revision: 'r', ...o });

const sha = (b: Buffer): string => createHash('sha256').update(b).digest('hex');
const body = Buffer.from('hello model');
const files: ModelFile[] = [{ name: 'a.onnx', size: body.length, sha256: sha(body) }];

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'hb-model-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const respond = (data: Buffer, status = 200): Response =>
  new Response(new Uint8Array(data), { status });

describe('model manager', () => {
  it('downloads a file that has its own https URL from that URL', async () => {
    const urls: string[] = [];
    const m = createModelManager({
      dir,
      files: [{ ...files[0]!, url: 'https://other.example.com/x/a.onnx' }],
      fetchFn: async (url) => {
        urls.push(url);
        return respond(body);
      },
    });
    await m.ensure(() => undefined);
    expect(urls).toEqual(['https://other.example.com/x/a.onnx']);
    expect(await m.isReady()).toBe(true);
  });

  it('downloads, checks and renames; reports progress to 100', async () => {
    const m = createModelManager({ dir, files, fetchFn: async () => respond(body) });
    const progress: number[] = [];
    await m.ensure((p) => progress.push(p));
    expect(await m.isReady()).toBe(true);
    expect(await readFile(join(dir, 'a.onnx'))).toEqual(body);
    expect(progress.at(-1)).toBe(100);
    expect(await readdir(dir)).toEqual(['a.onnx']);
  });

  it('rejects a wrong hash and leaves no file or temp file', async () => {
    const bad = Buffer.from('hello modeX');
    const m = createModelManager({ dir, files, fetchFn: async () => respond(bad) });
    await expect(m.ensure(() => undefined)).rejects.toThrow(/integrity/);
    expect(await readdir(dir)).toEqual([]);
    expect(await m.isReady()).toBe(false);
  });

  it('rejects a truncated body and leaves no file or temp file', async () => {
    const m = createModelManager({
      dir,
      files,
      fetchFn: async () => respond(body.subarray(0, body.length - 3)),
    });
    await expect(m.ensure(() => undefined)).rejects.toThrow(/integrity/);
    expect(await readdir(dir)).toEqual([]);
    expect(await m.isReady()).toBe(false);
  });

  it('treats a truncated file on disk as not ready and replaces it', async () => {
    await writeFile(join(dir, 'a.onnx'), body.subarray(0, 4));
    const m = createModelManager({ dir, files, fetchFn: async () => respond(body) });
    expect(await m.isReady()).toBe(false);
    await m.ensure(() => undefined);
    expect(await readFile(join(dir, 'a.onnx'))).toEqual(body);
  });

  it('rejects a body larger than expected', async () => {
    const m = createModelManager({
      dir,
      files,
      fetchFn: async () => respond(Buffer.concat([body, body])),
    });
    await expect(m.ensure(() => undefined)).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('rejects HTTP errors and non-https base URLs', async () => {
    const m = createModelManager({ dir, files, fetchFn: async () => respond(body, 404) });
    await expect(m.ensure(() => undefined)).rejects.toThrow(/HTTP 404/);
    const plain = createModelManager({
      dir,
      files,
      baseUrl: 'http://example.com/',
      fetchFn: async () => respond(body),
    });
    await expect(plain.ensure(() => undefined)).rejects.toThrow(/https/);
  });

  it('does not download a file that is already valid, and redownloads a damaged one', async () => {
    let calls = 0;
    const m = createModelManager({
      dir,
      files,
      fetchFn: async () => (calls++, respond(body)),
    });
    await m.ensure(() => undefined);
    await m.ensure(() => undefined);
    expect(calls).toBe(1);
    await writeFile(join(dir, 'a.onnx'), 'tampered!!!');
    expect(await m.isReady()).toBe(false);
    await m.ensure(() => undefined);
    expect(calls).toBe(2);
    expect(await m.isReady()).toBe(true);
  });

  it('refuses names outside the pinned list', () => {
    const m = createModelManager({ dir, files, fetchFn: async () => respond(body) });
    expect(() => m.pathOf('../evil.dll')).toThrow();
  });

  it('aborts a stalled download and leaves no temp file', async () => {
    const fetchFn = async (): Promise<Response> =>
      new Response(new ReadableStream({ start: () => undefined })); // never sends data
    const m = createModelManager({ dir, files, fetchFn, stallTimeoutMs: 50 });
    await expect(m.ensure(() => undefined)).rejects.toThrow();
    expect(await readdir(dir)).toEqual([]);
  });

  it('uses a unique temp name per attempt', async () => {
    const seen: string[][] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const fetchFn = async (): Promise<Response> => {
      const stream = new ReadableStream<Uint8Array>({
        async start(c) {
          c.enqueue(new Uint8Array(body.subarray(0, 1)));
          await gate;
          c.enqueue(new Uint8Array(body.subarray(1)));
          c.close();
        },
      });
      return new Response(stream);
    };
    const m = createModelManager({ dir, files, fetchFn });
    const p1 = m.ensure(() => undefined);
    const p2 = m.ensure(() => undefined);
    await new Promise((r) => setTimeout(r, 100));
    seen.push(await readdir(dir));
    release();
    await Promise.allSettled([p1, p2]); // the final rename may race on Windows; not under test
    expect(seen[0]).toHaveLength(2);
    expect(new Set(seen[0]).size).toBe(2);
  });
});
