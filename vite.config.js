import { defineConfig } from 'vite';

// GitHub Pages runs Jekyll by default, which silently drops any file whose
// name starts with "_" (e.g. Rollup's "_commonjsHelpers-xxxx.js"). We ship a
// .nojekyll file from /public AND make sure no emitted file starts with "_".
const safeName = (pattern) => (info) => {
  const name = info.name || info.names?.[0] || '';
  if (!/^[_.]/.test(name)) return pattern;
  // Rollup patterns may still contain placeholders; only swap out [name].
  const base = name.split('/').pop().replace(/^[_.]+/, '').replace(/\.[^.]+$/, '') || 'chunk';
  return pattern.replace('[name]', base);
};

export default defineConfig({
  base: './',
  build: {
    outDir: 'docs',
    emptyOutDir: true,
    target: 'esnext',
    rollupOptions: {
      output: {
        entryFileNames: safeName('assets/[name]-[hash].js'),
        chunkFileNames: safeName('assets/[name]-[hash].js'),
        assetFileNames: safeName('assets/[name]-[hash][extname]'),
        manualChunks: {
          ffmpeg: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
          fonts: ['opentype.js'],
          archive: ['fflate'],
        },
      },
    },
  },
  worker: {
    format: 'es',
    rollupOptions: {
      output: {
        entryFileNames: safeName('assets/[name]-[hash].js'),
        chunkFileNames: safeName('assets/[name]-[hash].js'),
        assetFileNames: safeName('assets/[name]-[hash][extname]'),
      },
    },
  },
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util', '@ffmpeg/core'],
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    // Mirror GitHub Pages: it sends no COOP/COEP headers.
    headers: {},
  },
  test: {
    include: ['tests/unit/**/*.test.js'],
    environment: 'happy-dom',
  },
});
