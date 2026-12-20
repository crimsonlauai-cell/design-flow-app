import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

// The test server (用家體驗場) serves the site under /design/ and the API under
// /designapi/. Both names come from IT; see docs/TESTENV.md.
const BASE_PATH = '/design/';
const API_PATH = '/designapi';
const API_PORT = 8787;

// https://vitejs.dev/config/
export default defineConfig({
  // Without this the built site is a blank page on the test server.
  base: BASE_PATH,
  plugins: [
    react(),
    // Puts the version into the browser tab title, so v1 and the archived v0
    // can be told apart at a glance.
    { name: 'app-version-title', transformIndexHtml: (html) => html.replaceAll('%APP_VERSION%', version) },
  ],
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // The .msg parser pulls in iconv-lite, which needs Node's Buffer and
      // stops the whole page loading in a browser. See the shim's header.
      'iconv-lite': fileURLToPath(new URL('./src/lib/shims/iconv-lite.js', import.meta.url)),
    },
  },
  server: {
    port: 5175,
    // `npm run dev` reaches the API on this machine exactly as the browser
    // reaches it on the test server: same /designapi path, no hard-coded host.
    proxy: { [API_PATH]: `http://127.0.0.1:${API_PORT}` },
  },
  preview: {
    port: 5175,
  },
});
