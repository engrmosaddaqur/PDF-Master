import path from 'path';
import { defineConfig, type Plugin } from 'vitest/config';

const stubWorkerUrlPlugin: Plugin = {
  name: 'stub-worker-url',
  enforce: 'pre',
  resolveId(source) {
    if (source.includes('?worker&url') || source.endsWith('?worker')) {
      return `\0virtual:${source}`;
    }
    return null;
  },
  load(id) {
    if (id.startsWith('\0virtual:')) {
      return 'export default "";';
    }
    return null;
  },
};

export default defineConfig({
  plugins: [stubWorkerUrlPlugin],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/__tests__/**/*.test.ts'],
  },
});
