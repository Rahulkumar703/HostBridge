// Recognizer and VAD settings for the subtitle worker (ADR-0016). Kept free of Node and sherpa
// imports so they can be unit tested. Field names follow sherpa-onnx-node 2.0.3 (spike bench2.cjs,
// 2026-12-06).

/** Silence this long ends a phrase (seconds). Spike value: text 0.35 to 0.75 s after speech end. */
export const VAD_MIN_SILENCE_S = 0.4;
/** Shorter sounds are ignored (seconds). */
export const VAD_MIN_SPEECH_S = 0.2;
/** A phrase is force-split at this length (seconds), so a monologue still gets lines. */
export const VAD_MAX_SPEECH_S = 12;
/** Silero VAD takes exactly this many samples per call at 16 kHz. */
export const VAD_WINDOW_SAMPLES = 512;
export const VAD_THRESHOLD = 0.5;
/** Seconds of audio the VAD may hold per source before the engine drains it. */
export const VAD_BUFFER_S = 60;
/** Silence appended to each phrase before decoding, so the last word is not cut (seconds). */
export const TRAILING_SILENCE_S = 0.4;
/**
 * Hotword boost. 3 fixed Kubernetes and PostgreSQL in the spike, but with about 300 built-in terms
 * it also pulled ordinary words toward technical ones (user report 2026-12-06). 1.5 keeps the
 * boost gentle; the text correction after decoding still fixes the clear cases.
 */
export const HOTWORDS_SCORE = 1.5;
/** Hotwords need beam search; greedy search ignores them. */
export const DECODING_METHOD = 'modified_beam_search';

export interface ModelPaths {
  encoder: string;
  decoder: string;
  joiner: string;
  tokens: string;
  /** `bpe.vocab` generated from tokens.txt (see tokensToBpeVocab). */
  bpeVocab: string;
}

/**
 * Offline recognizer for a NeMo (Parakeet TDT) transducer, run once per spoken phrase.
 * `modelType: 'nemo_transducer'` selects the NeMo decoder. With `modelingUnit: 'bpe'` and a
 * `bpeVocab`, `modified_beam_search` accepts hotwords per stream (`createStream('A/B')`).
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
      modelingUnit: 'bpe',
      bpeVocab: paths.bpeVocab,
    },
    decodingMethod: DECODING_METHOD,
    hotwordsScore: HOTWORDS_SCORE,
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

/** `bpe.vocab` for hotwords: one line per token of tokens.txt, `token<TAB>-1.0`. */
export function tokensToBpeVocab(tokensText: string): string {
  const lines = tokensText
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '')
    .map((l) => `${l.split(' ')[0] ?? ''}\t-1.0`);
  return lines.join('\n') + '\n';
}
