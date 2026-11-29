import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.VITE_DEV_API_TARGET || 'http://127.0.0.1:5000';
  return {
    plugins: [react()],
    server: {
      // Proxying keeps the API same-origin in development so the httpOnly refresh cookie
      // is first-party (SameSite=Lax) and no CORS preflight is needed.
      proxy: {
        '/api': { target, changeOrigin: true },
        '/uploads': { target, changeOrigin: true }
      }
    },
    build: {
      sourcemap: false,
      target: 'es2020',
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('react-router')) return 'router';
              if (id.includes('lucide-react')) return 'icons';
              if (id.includes('react')) return 'react';
              return 'vendor';
            }
          }
        }
      }
    }
  };
});
