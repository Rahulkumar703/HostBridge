// The models the user can choose (ADR-0016). Fixed in code: ids, file names, sizes and SHA-256
// values. The page can only send an id; it never sends a path or URL. No Electron imports.
import type { SubtitleModelId } from '@hostbridge/shared';
import type { ModelFile } from './model-manager';

export interface ModelDefinition {
  id: SubtitleModelId;
  label: string;
  description: string;
  /** Measured private memory added when loaded (MB). Shown to the user as "about". */
  approxExtraMemoryMb: number;
  /** Threads of the recognizer. */
  numThreads: number;
  modelName: string;
  revision: string;
  baseUrl: string;
  /** Folder name under userData/models. */
  dirName: string;
  files: readonly ModelFile[];
  /** Which pinned file is which. */
  names: { encoder: string; decoder: string; joiner: string; tokens: string; vad: string };
}

/**
 * Parakeet files come from Hugging Face at a pinned commit; SHA-256 values are the Git LFS hashes
 * Hugging Face lists, checked by us against the downloaded (or earlier extracted) files on
 * 2026-12-06. tokens.txt is not LFS: its SHA-256 was computed from the file at the pinned commit.
 * The 110M int8 files are not in the csukuangfj repository (empty there; only the GitHub release
 * archive has them), so they come from a third-party Hugging Face repository (punitd) at a pinned
 * commit. Checked 2026-12-06: tokens.txt equals the official one; the model decodes the test
 * WAVs like the official archive. Same SHA-256 trust as every pinned file.
 */
const PARAKEET_110M_REVISION = '66a4fa70643dc7ce25c9b38b2f87e1b35ddad33d';
const PARAKEET_06B_REVISION = '84b478d541cdbf0c296a7ab5f1e20a6f8f998114';
/**
 * Silero VAD (voice activity detection), the same file for both models, from the sherpa-onnx
 * release page. Pinned by size and SHA-256 (checked 2026-12-06). Each model folder holds a copy
 * (0.6 MB) so a model folder stays self-contained and removeModel needs no sharing rules.
 */
export const VAD_FILE: ModelFile = {
  name: 'silero_vad.onnx',
  size: 643_854,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
  url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx',
};

const hf = (repo: string, revision: string, owner = 'csukuangfj'): string =>
  `https://huggingface.co/${owner}/${repo}/resolve/${revision}/`;

export const MODEL_DEFINITIONS: Readonly<Record<SubtitleModelId, ModelDefinition>> = {
  'parakeet-110m': {
    id: 'parakeet-110m',
    label: 'Parakeet 110M (default)',
    description: 'Fast and light. Each phrase appears about half a second after you stop speaking.',
    approxExtraMemoryMb: 260,
    numThreads: 2,
    modelName: 'NVIDIA Parakeet TDT transducer 110M (int8)',
    revision: PARAKEET_110M_REVISION,
    baseUrl: hf(
      'sherpa-onnx-nemo-parakeet_tdt_transducer_110m-en-36000-int8',
      PARAKEET_110M_REVISION,
      'punitd',
    ),
    dirName: 'subtitles-parakeet-110m',
    files: [
      {
        name: 'encoder.int8.onnx',
        size: 131_113_202,
        sha256: '0f35509ddeb9b39002fb077d979a9fe74f06eb0bc4dd5c34f512f82e5111d657',
      },
      {
        name: 'decoder.int8.onnx',
        size: 3_955_863,
        sha256: 'f7c331c5504c2e593c76ed22b728e3f554af6c4a383dde862e719ced08b1da19',
      },
      {
        name: 'joiner.int8.onnx',
        size: 1_411_403,
        sha256: 'bf7dff69e9f2cdbe9943d70da358f38b361c115ba0105bae7e908e0d6ec782f6',
      },
      {
        name: 'tokens.txt',
        size: 9_953,
        sha256: '450e56bd2f036fe5b6aa821865838cc5aa9d8b0106134ce9a9ba0664abe6cd10',
      },
      VAD_FILE,
    ],
    names: {
      encoder: 'encoder.int8.onnx',
      decoder: 'decoder.int8.onnx',
      joiner: 'joiner.int8.onnx',
      tokens: 'tokens.txt',
      vad: 'silero_vad.onnx',
    },
  },
  'parakeet-0.6b': {
    id: 'parakeet-0.6b',
    label: 'Parakeet 0.6B (best quality)',
    description: 'Most accurate. Needs about 800 MB of memory and more CPU.',
    approxExtraMemoryMb: 810,
    numThreads: 2,
    modelName: 'NVIDIA Parakeet TDT 0.6B v2 (int8)',
    revision: PARAKEET_06B_REVISION,
    baseUrl: hf('sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8', PARAKEET_06B_REVISION),
    dirName: 'subtitles-parakeet-0.6b',
    files: [
      {
        name: 'encoder.int8.onnx',
        size: 652_282_309,
        sha256: '92a10bd9c23936ea0566c29f963bc57c2a5df4261b6a8921c39abea66557ca8b',
      },
      {
        name: 'decoder.int8.onnx',
        size: 7_257_753,
        sha256: '4d097bae3bac5c96018d5293ba39f1b657296102b142affda40378f38b020f41',
      },
      {
        name: 'joiner.int8.onnx',
        size: 1_739_080,
        sha256: '77a29f3e5ac7d37074e0af465391b80f314015d5b97f0f90c6c7767f1d56f428',
      },
      {
        name: 'tokens.txt',
        size: 9_384,
        sha256: 'ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d',
      },
      VAD_FILE,
    ],
    names: {
      encoder: 'encoder.int8.onnx',
      decoder: 'decoder.int8.onnx',
      joiner: 'joiner.int8.onnx',
      tokens: 'tokens.txt',
      vad: 'silero_vad.onnx',
    },
  },
};
