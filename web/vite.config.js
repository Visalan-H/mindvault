import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  // The server's PORT lives in the root .env, one level up.
  const env = loadEnv(mode, '..', '');
  const port = process.env.PORT || env.PORT || 3001;
  return {
    plugins: [react()],
    server: { proxy: { '/api': `http://localhost:${port}` } },
  };
});
