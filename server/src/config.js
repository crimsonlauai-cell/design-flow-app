import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const authMode = env.AUTH_MODE || 'password';

  if (!['m365', 'password', 'dev'].includes(authMode)) {
    throw new Error(`AUTH_MODE must be "m365", "password", or "dev", got "${authMode}"`);
  }
  if (authMode === 'dev' && nodeEnv === 'production') {
    throw new Error('AUTH_MODE=dev is not allowed when NODE_ENV=production.');
  }
  if (authMode === 'm365' && (!env.M365_TENANT_ID || !env.M365_API_CLIENT_ID)) {
    throw new Error('AUTH_MODE=m365 needs M365_TENANT_ID and M365_API_CLIENT_ID.');
  }
  if (authMode === 'password' && String(env.AUTH_TOKEN_SECRET || '').length < 32) {
    throw new Error('AUTH_MODE=password needs AUTH_TOKEN_SECRET with at least 32 characters.');
  }

  return {
    nodeEnv,
    port: Number(env.PORT) || 8787,
    corsOrigins: list(env.CORS_ORIGINS || 'http://localhost:5175'),
    authMode,
    tokenSecret: env.AUTH_TOKEN_SECRET || '',
    // File storage. All three of URL, user and password must be set, otherwise
    // the /files routes answer 503 and the frontend keeps using Google Drive.
    nextcloud:
      env.NEXT_CLOUD_URL && env.NEXT_CLOUD_USERNAME && env.NEXT_CLOUD_PASSWORD
        ? {
            url: env.NEXT_CLOUD_URL,
            user: env.NEXT_CLOUD_USERNAME,
            password: env.NEXT_CLOUD_PASSWORD,
            root: env.NEXT_CLOUD_MAIN_FOLDER || 'DesignFlow',
          }
        : null,
    tenantId: env.M365_TENANT_ID || '',
    apiClientId: env.M365_API_CLIENT_ID || '',
    db: {
      host: env.DB_HOST || '127.0.0.1',
      port: Number(env.DB_PORT) || 3306,
      user: env.DB_USER || 'root',
      password: env.DB_PASSWORD || '',
      database: env.DB_NAME || 'design_flow',
    },
  };
}
