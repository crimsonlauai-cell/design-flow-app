import { loadConfig } from './config.js';
import { createDb } from './db.js';
import { createApp } from './app.js';

const config = loadConfig();
const db = createDb(config.db);
const app = createApp({ config, db });

// Roles are managed in the database. Warn (don't refuse to start) when nobody
// can manage users yet, so the first admin isn't a silent lock-out.
const admin = await db.one("SELECT id FROM users WHERE role = 'System Admin' AND status = 'active' LIMIT 1");
if (!admin) {
  console.warn('No active System Admin exists. Create one in the database — see the "FIRST SYSTEM ADMIN" notes at the bottom of db/schema.sql.');
}

const server = app.listen(config.port, () => {
  console.log(`Design Flow API on :${config.port} (auth: ${config.authMode}, env: ${config.nodeEnv})`);
});

const shutdown = () => server.close(() => db.close().then(() => process.exit(0)));
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
