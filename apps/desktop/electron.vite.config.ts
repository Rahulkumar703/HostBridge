import { defineConfig, loadEnv } from 'electron-vite';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// A preprod or prod build must say where the API and LiveKit are: refuse to build otherwise, so a
// broken installer is never produced (the app also checks this when it starts).
export default defineConfig(({ mode }) => {
  if (mode === 'preprod' || mode === 'prod') {
    const env = loadEnv(mode, process.cwd(), 'MAIN_VITE_');
    for (const name of ['MAIN_VITE_API_URL', 'MAIN_VITE_LIVEKIT_URL']) {
      if (!env[name]) throw new Error(`${name} is required for --mode ${mode} (see env.example)`);
    }
  }
  return config;
});

const config = {
  main: {
    build: {
      // The shared package is TypeScript source, so it must be bundled, not required at runtime.
      externalizeDeps: { exclude: ['@hostbridge/shared'] },
      // Second entry: the subtitle utility process (ADR-0016). sherpa-onnx-node is a native
      // addon in `dependencies`, so it stays external (not bundled) and is loaded from node_modules.
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'subtitle-worker': resolve(__dirname, 'src/main/subtitles/worker.ts'),
        },
      },
    },
  },
  preload: {
    build: {
      // A sandboxed preload cannot load other files; everything is bundled into one script.
      externalizeDeps: false,
      isolatedEntries: true,
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    build: {
      // Keep the renderer bundle small (resource budgets, NFR-01).
      minify: true,
      // Never inline the PCM worklet as a data: URL: the CSP (script-src 'self') would block it.
      assetsInlineLimit: (file: string) => (file.includes('pcmWorklet') ? false : undefined),
    },
  },
};
