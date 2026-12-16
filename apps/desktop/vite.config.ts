import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ command }) => ({
  base: './',
  html: command === 'serve' ? { cspNonce: 'tftgg-local-development' } : undefined,
  plugins: [react(), {
    name: 'tftgg-development-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace("script-src 'self'", "script-src 'self' 'nonce-tftgg-local-development'");
    },
  }],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': { target: 'http://127.0.0.1:8080' } },
  },
  build: {
    outDir: 'dist', emptyOutDir: true, sourcemap: false,
    // Keep the bundled observations and image index cacheable across UI-only builds.
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [
          { name: 'guide-data', test: /[\\/]src[\\/](?:guide-library\.json|tft-art\.generated\.ts)$/ },
        ] },
      },
    },
  },
}));
