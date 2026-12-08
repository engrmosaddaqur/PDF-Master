import path from 'path';
import { pathToFileURL } from 'url';
import { defineConfig, type Plugin } from 'vitest/config';

const pdfWorkerFileUrl = pathToFileURL(
  path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist/build/pdf.worker.mjs')
).href;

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
      if (id.includes('pdfWorker')) {
        return `export default ${JSON.stringify(pdfWorkerFileUrl)};`;
      }
      return 'export default "";';
    }
    return null;
  },
};

export default defineConfig({
  plugins: [stubWorkerUrlPlugin],
  define: {
    'import.meta.env.VITE_PDFJS_STANDARD_FONTS_URL': JSON.stringify(
      path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist/standard_fonts') + path.sep
    ),
    'import.meta.env.VITE_PDFJS_CMAPS_URL': JSON.stringify(
      path.resolve(import.meta.dirname, 'node_modules/pdfjs-dist/cmaps') + path.sep
    ),
  },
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
