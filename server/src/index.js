import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createApp } from './app.js';

const config = loadConfig();
const db = createDb(config.db);
const app = createApp({ config, db });

try {
  await app.locals.initialize();
} catch (error) {
  await db.close();
  throw error;
}

const server = app.listen(config.port, () => {
  console.log(`Design Flow API on :${config.port} (auth: ${config.authMode}, env: ${config.nodeEnv})`);
});

const shutdown = () => server.close(() => db.close().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
