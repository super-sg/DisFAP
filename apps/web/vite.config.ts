import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';

// Minimal Vite setup for the React 19 client. The control-plane origin is
// injected at build time via VITE_API_BASE_URL (see src/api/client.ts); in dev
// the proxy below lets the app talk to a locally-running services/api.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // Preserve Host and Origin for the local marketplace's CSRF check.
      '^/api/(local|streaming|partners)(/|$)': {
        target: 'http://127.0.0.1:4173',
        changeOrigin: false,
      },
      // Dev-only convenience: forward API + broker WS to the local stack.
      '/api': {
        target: `http://localhost:${process.env.API_PORT || '3000'}`,
        changeOrigin: true,
      },
      '/tunnel': {
        target: `ws://localhost:${process.env.BROKER_PORT || '8080'}`,
        ws: true,
      },
    },
  },
  build: {
    target: 'es2023',
    sourcemap: true,
    rollupOptions: {
      input: {
        // The main DisFAP app (OIDC-gated) and the standalone AI page opened by
        // the guest browser. The AI page has its own entry so it does not pass
        // through the OIDC AuthGate: it authenticates with the session token.
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        ai: fileURLToPath(new URL('./ai.html', import.meta.url)),
      },
    },
  },
});
