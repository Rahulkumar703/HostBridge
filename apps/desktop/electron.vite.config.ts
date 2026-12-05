import { defineConfig, loadEnv } from 'electron-vite';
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
    },
  },
};
