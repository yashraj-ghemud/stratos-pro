import { defineConfig } from 'vite';
// Self-contained config: inline (empty) PostCSS so Vite doesn't pick up configs from parent folders.
export default defineConfig({
  css: { postcss: { plugins: [] } },
  server: { port: 5199 },
  preview: { port: 5199 },
  build: { chunkSizeWarningLimit: 2000 }
});
