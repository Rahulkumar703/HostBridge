import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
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
});
