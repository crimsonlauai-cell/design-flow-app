// Before a new build goes live: does its .env work? Opens no port and changes
// nothing. Run in the API folder: node src/preflight.js
import 'dotenv/config';
import { loadConfig } from './config.js';
import { createPool, createMysqlStateStore } from './stateStore.js';
import { createNextcloud } from './nextcloud.js';
import { createLlm } from './llm.js';

const config = loadConfig(); // throws naming whatever is missing, never a value
const check = async (name, fn, required = true) => {
  const r = await fn().catch((e) => `error: ${e.message}`);
  const ok = r === true;
  console.log(`${ok ? 'OK  ' : required ? 'FAIL' : 'note'} ${name}${ok ? '' : ` - ${r}`}`);
  return ok || !required;
};

console.log(`OK   .env complete, API port ${config.port}, MySQL port ${config.db.port}`);
const results = [
  await check('MySQL', () => createMysqlStateStore(createPool(config.db)).ping()),
  await check('Nextcloud', () => createNextcloud(config.nextcloud).ping()),
  config.llm ? await check('Language model', () => createLlm(config.llm).ping(), false) : true,
];
const ready = results.every(Boolean);
console.log(ready ? 'READY' : 'NOT READY - do not switch over');
process.exit(ready ? 0 : 1);
