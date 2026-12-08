// Recognizer and VAD settings for the subtitle worker (ADR-0016). Kept free of Node and sherpa
// imports so they can be unit tested. Field names follow sherpa-onnx-node 2.0.3 (spike bench2.cjs,
// 2026-12-06).

/**
 * Silence this long ends a phrase (seconds). The spike used 0.4 s (text 0.35 to 0.75 s after speech
 * end), which cut long speech at every small breath or thinking pause; 0.8 s keeps a sentence together
 * and the text arrives about 0.4 s later than before (decision 2026-12-09).
 */
export const VAD_MIN_SILENCE_S = 0.8;
/** Shorter sounds are ignored (seconds). */
export const VAD_MIN_SPEECH_S = 0.2;
/** A phrase is force-split at this length (seconds), so a monologue still gets lines. */
export const VAD_MAX_SPEECH_S = 15;
/** Silero VAD takes exactly this many samples per call at 16 kHz. */
export const VAD_WINDOW_SAMPLES = 512;
export const VAD_THRESHOLD = 0.5;
/** Seconds of audio the VAD may hold per source before the engine drains it. */
export const VAD_BUFFER_S = 60;
/** Silence appended to each phrase before decoding, so the last word is not cut (seconds). */
export const TRAILING_SILENCE_S = 0.4;
/** Plain greedy decoding: no hotwords, so no beam search is needed. */
export const DECODING_METHOD = 'greedy_search';

export interface ModelPaths {
  encoder: string;
  decoder: string;
  joiner: string;
  tokens: string;
}

/**
 * Offline recognizer for a NeMo (Parakeet TDT) transducer, run once per spoken phrase.
 * `modelType: 'nemo_transducer'` selects the NeMo decoder.
 */
export function buildOfflineRecognizerConfig(paths: ModelPaths, numThreads: number) {
  return {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: paths.encoder, decoder: paths.decoder, joiner: paths.joiner },
      tokens: paths.tokens,
      numThreads,
      provider: 'cpu',
      debug: 0,
      modelType: 'nemo_transducer',
    },
    decodingMethod: DECODING_METHOD,
  };
}

/** Silero VAD (one instance per audio source). */
export function buildVadConfig(modelPath: string) {
  return {
    sileroVad: {
      model: modelPath,
      threshold: VAD_THRESHOLD,
      minSilenceDuration: VAD_MIN_SILENCE_S,
      minSpeechDuration: VAD_MIN_SPEECH_S,
      windowSize: VAD_WINDOW_SAMPLES,
      maxSpeechDuration: VAD_MAX_SPEECH_S,
    },
    sampleRate: 16000,
    debug: false,
    numThreads: 1,
  };
}
