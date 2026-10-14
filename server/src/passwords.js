import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);
const KEY_LENGTH = 64;
const COST = 16384;
const SALT_BYTES = 16;
const MAXMEM = 64 * 1024 * 1024;

export async function hashPassword(password) {
  const salt = randomBytes(SALT_BYTES);
  const derived = await scrypt(password, salt, KEY_LENGTH, { N: COST, r: 8, p: 1, maxmem: MAXMEM });
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password, encoded) {
  const [algorithm, saltHex, hashHex] = String(encoded || '').split('$');
  const validFormat =
    algorithm === 'scrypt' &&
    /^[a-f0-9]{32}$/i.test(saltHex || '') &&
    /^[a-f0-9]{128}$/i.test(hashHex || '');
  const salt = validFormat ? Buffer.from(saltHex, 'hex') : Buffer.alloc(SALT_BYTES);
  const expected = validFormat ? Buffer.from(hashHex, 'hex') : Buffer.alloc(KEY_LENGTH);
  const actual = await scrypt(typeof password === 'string' ? password : '', salt, expected.length, {
    N: COST,
    r: 8,
    p: 1,
    maxmem: MAXMEM,
  });
  return validFormat && timingSafeEqual(actual, expected);
}

export function validatePassword(password) {
  return typeof password === 'string' && password.length >= 12 && password.length <= 128;
}
