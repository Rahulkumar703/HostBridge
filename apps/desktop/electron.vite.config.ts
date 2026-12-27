import { defineConfig, loadEnv } from 'electron-vite';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolveEnvironment } from './src/main/config';
import { ENVIRONMENT_IDS, buildEnvironmentList } from './src/main/environments';

// A preprod or prod build must say where the API and LiveKit are: refuse to build otherwise, so a
// broken installer is never produced (the app also checks this when it starts).
export default defineConfig(({ mode }) => {
  if (mode === 'preprod' || mode === 'prod') {
    const env = loadEnv(mode, process.cwd(), 'MAIN_VITE_');
    for (const name of ['MAIN_VITE_API_URL', 'MAIN_VITE_LIVEKIT_URL']) {
      if (!env[name]) throw new Error(`${name} is required for --mode ${mode} (see .env.example)`);
    }
  }
  // The addresses of ALL environments go into the build (ADR-0020): the user may pick another
  // environment's API or LiveKit address in the app. Env files are git-ignored and may be missing
  // or empty ("Not set"). Only addresses are baked in, never secrets.
  const raw: Parameters<typeof buildEnvironmentList>[0] = {};
  for (const id of ENVIRONMENT_IDS) {
    const env = loadEnv(id, process.cwd(), 'MAIN_VITE_');
    raw[id] = { api: env['MAIN_VITE_API_URL'], livekit: env['MAIN_VITE_LIVEKIT_URL'] };
  }
  const environments = buildEnvironmentList(raw, resolveEnvironment(mode));
  return {
    ...config,
    main: {
      ...config.main,
      define: { __HOSTBRIDGE_ENVIRONMENTS__: JSON.stringify(environments) },
    },
  };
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
      minify: true, // read again at every page load
      // `float`: the small preload of the browser's own window (ADR-0039).
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          float: resolve(__dirname, 'src/preload/float.ts'),
        },
      },
    },
  },
  renderer: {
    plugins: [react(), tailwindcss()],
    build: {
      // Keep the renderer bundle small (resource budgets, NFR-01).
      minify: true,
      // The second page draws captions above a website in browser mode (ADR-0033).
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          captions: resolve(__dirname, 'src/renderer/captions.html'),
          float: resolve(__dirname, 'src/renderer/float.html'),
        },
      },
      // Never inline the PCM worklet as a data: URL: the CSP (script-src 'self') would block it.
      assetsInlineLimit: (file: string) => (file.includes('pcmWorklet') ? false : undefined),
    },
  },
};
