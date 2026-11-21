import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Dev: run the server on :4000 (npm run dev:server) and Vite on :5173 (npm run dev:web).
// Never run vite with --host: every proxied client would look like loopback (host access).
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:4000', ws: true },
      '/games': 'http://localhost:4000',
    },
  },
  build: { outDir: 'dist', emptyOutDir: true },
})
