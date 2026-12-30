import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// This configuration is loaded only when Vite starts in the preview directory.
export default defineConfig(({ command }) => {
  if (command !== 'serve') throw new Error('The student preview is development-only.');
  return {
    plugins: [react()],
    publicDir: false,
    server: {
      host: '127.0.0.1',
      port: 5174,
      strictPort: true,
      cors: false,
      fs: {
        strict: true,
        allow: [__dirname, resolve(__dirname, '../../student'), resolve(__dirname, '../../../node_modules')],
      },
      headers: {
        'Permissions-Policy': 'camera=(), microphone=()',
        'X-Frame-Options': 'DENY',
      },
    },
  };
});
