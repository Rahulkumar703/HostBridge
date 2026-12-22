import type * as PrismNs from 'prismjs';
import type { Token, TokenStream } from 'prismjs';

/**
 * Lazy Prism loader: this whole module (and prismjs) is only fetched with a dynamic import, so it
 * stays out of the startup bundle. Prism core plus only the needed grammars; no plugins, no DOM
 * highlighting (manual mode), and tokens are returned as data for React to render.
 */
type PrismCore = typeof PrismNs;

let loading: Promise<PrismCore> | null = null;

async function load(): Promise<PrismCore> {
  // Prism v1 component files read a global `Prism`; manual mode stops its auto highlight.
  (globalThis as { Prism?: unknown }).Prism = { manual: true, disableWorkerMessageHandler: true };
  const core = (await import('prismjs/components/prism-core')).default as PrismCore;
  // Order matters: each grammar extends the ones before it.
  await import('prismjs/components/prism-markup');
  await import('prismjs/components/prism-css');
  await import('prismjs/components/prism-clike');
  await import('prismjs/components/prism-javascript');
  await import('prismjs/components/prism-jsx');
  await import('prismjs/components/prism-typescript');
  await import('prismjs/components/prism-tsx');
  await import('prismjs/components/prism-java');
  await import('prismjs/components/prism-sql');
  await import('prismjs/components/prism-json');
  await import('prismjs/components/prism-bash');
  await import('prismjs/components/prism-python');
  await import('prismjs/components/prism-yaml');
  return core;
}

export function loadPrism(): Promise<PrismCore> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

export type { Token, TokenStream };
