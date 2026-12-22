import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@engine': path.resolve(rootDir, 'packages/engine/src'),
      '@patches': path.resolve(rootDir, 'patches'),
    },
  },
  test: {
    root: rootDir,
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
});
