import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // The API reads this same root .env, so its port is known here. The browser
  // then only ever talks to this site, and /designapi is forwarded to the API: no
  // CORS, and VITE_API_URL can stay empty. `vite preview` inherits this proxy.
  const env = loadEnv(mode, process.cwd(), '');
  const api = env.API_PROXY_TARGET || `http://127.0.0.1:${env.PORT || 8787}`;
  // Hostnames `vite preview` will answer to (comma-separated). Unset = any, which
  // suits an internal UAT box; list the real names to lock it down.
  const hosts = (env.PREVIEW_ALLOWED_HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean);

  return {
    base: '/design/',
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      port: 5175,
      proxy: { '/designapi': api },
    },
    preview: {
      port: 5175,
      allowedHosts: hosts.length ? hosts : true,
    },
  };
});
