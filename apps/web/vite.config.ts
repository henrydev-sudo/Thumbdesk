import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  // Ports come from the repository's root .env, shared with the API. Only this config reads
  // them: nothing here is exposed to the browser bundle.
  const rootEnv = loadEnv(mode, fileURLToPath(new URL('../..', import.meta.url)), '');
  const apiPort = process.env.API_PORT ?? rootEnv.API_PORT ?? '3001';
  const webPort = Number(process.env.WEB_PORT ?? rootEnv.WEB_PORT ?? '5280');
  const proxy = { '/api': { target: `http://localhost:${apiPort}`, changeOrigin: false } };
  return {
    plugins: [react()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    // strictPort: if the port is taken, stop with an error instead of moving to another one.
    server: { port: webPort, strictPort: true, host: true, proxy },
    preview: { port: webPort + 1, strictPort: true, proxy },
    worker: { format: 'es' },
  };
});
