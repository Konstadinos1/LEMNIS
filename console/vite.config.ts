import { join } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { readSourceVersion, versionStamp } from './versionStamp';

const REPOSITORY_ROOT = join(import.meta.dirname, '..');

export default defineConfig({
  plugins: [react(), versionStamp(readSourceVersion(REPOSITORY_ROOT))],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: { input: ['index.html', '404.html'] },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
  },
});
