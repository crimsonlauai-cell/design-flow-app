import 'dotenv/config';

const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || 'development';
  const authMode = env.AUTH_MODE || 'm365';

  if (authMode !== 'm365' && authMode !== 'dev') {
    throw new Error(`AUTH_MODE must be "m365" or "dev", got "${authMode}"`);
  }
  if (authMode === 'dev' && nodeEnv === 'production') {
    throw new Error('AUTH_MODE=dev is not allowed when NODE_ENV=production.');
  }
  if (authMode === 'm365' && (!env.M365_TENANT_ID || !env.M365_API_CLIENT_ID)) {
    throw new Error('AUTH_MODE=m365 needs M365_TENANT_ID and M365_API_CLIENT_ID.');
  }

  return {
    nodeEnv,
    port: Number(env.PORT) || 8787,
    corsOrigins: list(env.CORS_ORIGINS || 'http://localhost:5173'),
    authMode,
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
