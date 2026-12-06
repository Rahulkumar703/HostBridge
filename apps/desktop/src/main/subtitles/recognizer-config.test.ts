import { describe, expect, it } from 'vitest';
import {
  buildOfflineRecognizerConfig,
  buildVadConfig,
  VAD_MAX_SPEECH_S,
} from './recognizer-config';

const paths = { encoder: 'e', decoder: 'd', joiner: 'j', tokens: 't' };

describe('buildOfflineRecognizerConfig', () => {
  const c = buildOfflineRecognizerConfig(paths, 2);

  it('selects the NeMo transducer decoder, the paths and the thread count', () => {
    expect(c.modelConfig.modelType).toBe('nemo_transducer');
    expect(c.modelConfig.numThreads).toBe(2);
    expect(c.modelConfig.transducer).toEqual({ encoder: 'e', decoder: 'd', joiner: 'j' });
    expect(c.modelConfig.tokens).toBe('t');
  });

  it('decodes greedily and sets no hotword options', () => {
    expect(c.decodingMethod).toBe('greedy_search');
    expect(c).not.toHaveProperty('hotwordsScore');
  });
});

describe('buildVadConfig', () => {
  it('uses Silero with 512-sample windows, 0.4 s silence and a force split cap of 10 to 15 s', () => {
    const v = buildVadConfig('v.onnx');
    expect(v.sileroVad.model).toBe('v.onnx');
    expect(v.sileroVad.windowSize).toBe(512);
    expect(v.sileroVad.minSilenceDuration).toBe(0.4);
    expect(v.sampleRate).toBe(16000);
    expect(VAD_MAX_SPEECH_S).toBeGreaterThanOrEqual(10);
    expect(VAD_MAX_SPEECH_S).toBeLessThanOrEqual(15);
  });
});
