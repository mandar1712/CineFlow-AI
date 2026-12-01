import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const apiPort = Number(process.env.CINEFLOW_SERVER_PORT) || 5174

// Two builds from one codebase:
// - default (desktop): talks to the local CineFlow server; output in dist/ (served by the server).
// - `--mode web` (Netlify): everything runs in the browser; output in dist-web/.
// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const web = mode === 'web'
  return {
    plugins: [react()],
    define: {
      'import.meta.env.CINEFLOW_TARGET': JSON.stringify(web ? 'web' : 'desktop'),
    },
    // ffmpeg.wasm creates its own worker; pre-bundling breaks its worker URL in development.
    optimizeDeps: { exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'] },
    worker: { format: 'es' },
    build: web
      ? {
          outDir: 'dist-web',
          rollupOptions: { input: { main: 'index.html', 'speed-test': 'speed-test.html' } },
        }
      : {},
    server: {
      // The browser talks to one origin; Vite forwards /api to the local backend.
      proxy: {
        '/api': { target: `http://127.0.0.1:${apiPort}`, changeOrigin: false },
      },
    },
  }
})
