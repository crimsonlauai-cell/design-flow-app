import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto';

// ---------------------------------------------------------------------------
// One password for the whole site (SCL, 2026-12-25). 用家體驗場 is on the open
// internet and deletes here are permanent, so nothing but /health and /session
// answers without it. It says "one of us", not WHO: names and roles are still
// what the browser reports. Company e-mail login can replace this file later.
//
// A session is a signed expiry date in an HttpOnly cookie; the server keeps no
// list. The signing key comes from the password, so changing ACCESS_PASSWORD
// signs everyone out, and restarting the API does not.
// ---------------------------------------------------------------------------

const COOKIE = 'design_flow_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_FAILURES = 10;
const LOCK_MS = 15 * 60 * 1000;
export const MIN_PASSWORD_LENGTH = 12;

const sha256 = (s) => createHash('sha256').update(String(s)).digest();

function readCookie(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === COOKIE) return part.slice(at + 1).trim();
  }
  return '';
}

export function createAccess({ password, cookiePath, now = Date.now }) {
  if (String(password ?? '').length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The access password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  }
  const expected = sha256(password);
  const key = scryptSync(password, 'design-flow-session-v1', 32);
  const sign = (expires) => createHmac('sha256', key).update(String(expires)).digest('base64url');

  /** ip -> { count, until }: wrong passwords, forgotten LOCK_MS after the last one. */
  const failures = new Map();
  const failuresOf = (ip) => {
    const f = failures.get(ip);
    if (f && f.until <= now()) failures.delete(ip);
    return failures.get(ip);
  };

  // Secure always: browsers treat http://localhost as secure, so it works there too.
  const cookieOptions = { httpOnly: true, secure: true, sameSite: 'lax', path: cookiePath };

  const isOpen = (req) => {
    const [expires, signature] = readCookie(req).split('.');
    if (!/^\d+$/.test(expires || '') || !signature || Number(expires) <= now()) return false;
    return timingSafeEqual(sha256(signature), sha256(sign(expires)));
  };

  return {
    isOpen,

    login(req, res) {
      const locked = failuresOf(req.ip);
      if (locked?.count >= MAX_FAILURES) {
        const minutes = Math.ceil((locked.until - now()) / 60000);
        res.set('Retry-After', String(minutes * 60));
        return res.status(429).json({ status: 'error', code: 'locked', minutes, message: `Too many wrong passwords. Try again in ${minutes} minute(s).` });
      }
      const given = req.body?.password;
      if (typeof given !== 'string' || !timingSafeEqual(sha256(given), expected)) {
        if (failures.size > 5000) for (const ip of [...failures.keys()]) failuresOf(ip);
        failures.set(req.ip, { count: (locked?.count || 0) + 1, until: now() + LOCK_MS });
        return res.status(401).json({ status: 'error', code: 'wrong_password', message: 'Wrong password' });
      }
      failures.delete(req.ip);
      const expires = now() + SESSION_MS;
      res.cookie(COOKIE, `${expires}.${sign(expires)}`, { ...cookieOptions, maxAge: SESSION_MS });
      return res.json({ status: 'success', open: true });
    },

    logout(_req, res) {
      res.clearCookie(COOKIE, cookieOptions);
      res.json({ status: 'success', open: false });
    },

    /** Everything after this needs a session. */
    guard(req, res, next) {
      if (isOpen(req)) return next();
      return res.status(401).json({ status: 'error', code: 'login_required', message: 'Please enter the access password again · 請重新輸入密碼' });
    },
  };
}
