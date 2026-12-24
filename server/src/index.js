import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { API_PATH, loadConfig } from './config.js';
import { createAccess } from './access.js';
import { createPool, createMysqlStateStore } from './stateStore.js';
import { createNextcloud } from './nextcloud.js';
import { createLlm } from './llm.js';
import { createApp } from './app.js';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const config = loadConfig();

const app = createApp({
  stateStore: createMysqlStateStore(createPool(config.db)),
  dms: createNextcloud(config.nextcloud),
  llm: config.llm ? createLlm(config.llm) : null,
  access: createAccess({ password: config.accessPassword, cookiePath: API_PATH }),
  version,
});

// 127.0.0.1 only: the test server's proxy is the sole way in from outside.
app.listen(config.port, '127.0.0.1', () => {
  console.log(`Design Flow API v${version} on http://127.0.0.1:${config.port}/designapi`);
});
