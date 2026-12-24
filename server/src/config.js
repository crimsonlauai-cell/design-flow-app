// ---------------------------------------------------------------------------
// Every setting comes from the environment (server/.env). Nothing has a
// built-in default that could quietly point a test build at the wrong port,
// database or Nextcloud — a missing value stops the API at start-up instead.
// ---------------------------------------------------------------------------

import { MIN_PASSWORD_LENGTH } from './access.js';

/** URL prefix for every route. IT routes https://…/designapi/ to this API. */
export const API_PATH = '/designapi';

const REQUIRED = [
  'PORT',
  'DB_HOST',
  'DB_PORT',
  'DB_USER',
  'DB_PASSWORD',
  'DB_NAME',
  'NEXTCLOUD_URL',
  'NEXTCLOUD_USER',
  'NEXTCLOUD_PASSWORD',
  'NEXTCLOUD_ROOT',
  'ACCESS_PASSWORD',
];

export function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((k) => !String(env[k] ?? '').trim());
  if (missing.length) {
    // Names only — never echo a value from .env.
    throw new Error(`server/.env is missing: ${missing.join(', ')}. See server/.env.example.`);
  }
  if (String(env.VLLM_BASE_URL ?? '').trim()) {
    const llmMissing = ['VLLM_MODEL', 'VLLM_API_KEY'].filter((k) => !String(env[k] ?? '').trim());
    if (llmMissing.length) throw new Error(`server/.env sets VLLM_BASE_URL but is missing: ${llmMissing.join(', ')}.`);
  }
  if (env.ACCESS_PASSWORD.trim().length < MIN_PASSWORD_LENGTH) {
    throw new Error(`server/.env: ACCESS_PASSWORD must have at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  return {
    accessPassword: env.ACCESS_PASSWORD.trim(),
    port: Number(env.PORT),
    db: {
      host: env.DB_HOST,
      port: Number(env.DB_PORT),
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      database: env.DB_NAME,
    },
    // Optional: IT's language model. Unset means the API runs without it.
    llm: String(env.VLLM_BASE_URL ?? '').trim()
      ? { baseUrl: env.VLLM_BASE_URL.trim(), model: String(env.VLLM_MODEL ?? '').trim(), apiKey: String(env.VLLM_API_KEY ?? '').trim() }
      : null,
    nextcloud: {
      url: env.NEXTCLOUD_URL.replace(/\/+$/, ''),
      user: env.NEXTCLOUD_USER,
      password: env.NEXTCLOUD_PASSWORD,
      root: env.NEXTCLOUD_ROOT.replace(/^\/+|\/+$/g, ''),
    },
  };
}
