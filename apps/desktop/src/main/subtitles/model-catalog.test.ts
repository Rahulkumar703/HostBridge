import { describe, expect, it } from 'vitest';
import { SUBTITLE_MODEL_IDS } from '@hostbridge/shared';
import { MODEL_DEFINITIONS, VAD_FILE } from './model-catalog';

describe('model catalog', () => {
  it('has exactly the two Parakeet models and no zipformer', () => {
    expect(Object.keys(MODEL_DEFINITIONS).sort()).toEqual([...SUBTITLE_MODEL_IDS].sort());
    expect(Object.keys(MODEL_DEFINITIONS)).toEqual(['parakeet-110m', 'parakeet-0.6b']);
  });

  it('pins https base URLs at a 40-hex commit and 64-hex hashes on every file', () => {
    for (const d of Object.values(MODEL_DEFINITIONS)) {
      expect(d.baseUrl).toMatch(/^https:\/\/huggingface\.co\/.+\/resolve\/[0-9a-f]{40}\/$/);
      for (const f of d.files) {
        expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(f.size).toBeGreaterThan(0);
        if (f.url) expect(f.url.startsWith('https://')).toBe(true);
      }
    }
  });

  it('adds the pinned Silero VAD file to both models', () => {
    expect(VAD_FILE).toMatchObject({
      name: 'silero_vad.onnx',
      size: 643_854,
      sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
    });
    for (const d of Object.values(MODEL_DEFINITIONS)) {
      expect(d.files).toContain(VAD_FILE);
      expect(d.files.some((f) => f.name === d.names.vad)).toBe(true);
    }
  });

  it('keeps every named file in the pinned list and uses separate folders', () => {
    const dirs = new Set<string>();
    for (const d of Object.values(MODEL_DEFINITIONS)) {
      for (const n of Object.values(d.names)) expect(d.files.some((f) => f.name === n)).toBe(true);
      dirs.add(d.dirName);
    }
    expect(dirs.size).toBe(2);
  });
});
