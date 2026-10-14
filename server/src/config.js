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
  if (authMode === 'password' && Boolean(env.BOOTSTRAP_ADMIN_USERNAME) !== Boolean(env.BOOTSTRAP_ADMIN_PASSWORD)) {
    throw new Error('Set both BOOTSTRAP_ADMIN_USERNAME and BOOTSTRAP_ADMIN_PASSWORD, or neither after creating the first admin.');
  }
  if (
    authMode === 'password' &&
    env.BOOTSTRAP_ADMIN_USERNAME &&
    (!/^[a-z0-9._-]{3,255}$/i.test(env.BOOTSTRAP_ADMIN_USERNAME.trim()) ||
      !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(env.BOOTSTRAP_ADMIN_USERNAME.trim()))
  ) {
    throw new Error('BOOTSTRAP_ADMIN_USERNAME must be an email address.');
  }
  if (
    authMode === 'password' &&
    env.BOOTSTRAP_ADMIN_PASSWORD &&
    (String(env.BOOTSTRAP_ADMIN_PASSWORD).length < 12 || String(env.BOOTSTRAP_ADMIN_PASSWORD).length > 128)
  ) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD must be between 12 and 128 characters.');
  }
  if (
    authMode === 'password' &&
    env.BOOTSTRAP_ADMIN_DISPLAY_NAME &&
    (String(env.BOOTSTRAP_ADMIN_DISPLAY_NAME).trim().length < 2 ||
      String(env.BOOTSTRAP_ADMIN_DISPLAY_NAME).trim().length > 120)
  ) {
    throw new Error('BOOTSTRAP_ADMIN_DISPLAY_NAME must be between 2 and 120 characters.');
  }

  return {
    nodeEnv,
    port: Number(env.PORT) || 8787,
    corsOrigins: list(env.CORS_ORIGINS || 'http://localhost:5173'),
    authMode,
    tokenSecret: env.AUTH_TOKEN_SECRET || '',
    bootstrapAdminUsername: String(env.BOOTSTRAP_ADMIN_USERNAME || '').trim().toLowerCase(),
    bootstrapAdminPassword: env.BOOTSTRAP_ADMIN_PASSWORD || '',
    bootstrapAdminDisplayName: env.BOOTSTRAP_ADMIN_DISPLAY_NAME || 'System Administrator',
    tenantId: env.M365_TENANT_ID || '',
    apiClientId: env.M365_API_CLIENT_ID || '',
    bootstrapAdmins: list(env.BOOTSTRAP_ADMIN_EMAILS).map((e) => e.toLowerCase()),
    db: {
      host: env.DB_HOST || '127.0.0.1',
      port: Number(env.DB_PORT) || 3306,
      user: env.DB_USER || 'root',
      password: env.DB_PASSWORD || '',
      database: env.DB_NAME || 'design_flow',
    },
  };
}
