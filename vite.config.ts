import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';

export default defineConfig(({ mode }) => {
  const backendPort = Number(process.env.PORT ?? 4173);

  return {
    plugins: [react(), vanillaExtractPlugin()],
    define: {
      'process.env': {
        NODE_ENV: mode,
      },
    },
    server: {
      proxy: {
        '/api': `http://127.0.0.1:${backendPort}`,
        '/ws': {
          target: `ws://127.0.0.1:${backendPort}`,
          ws: true,
        },
      },
    },
  };
});
