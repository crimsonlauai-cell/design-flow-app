import { createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, SignJWT } from 'jose';
import { HttpError } from './http.js';
import { ADMIN } from './roles.js';
import { hashPassword, verifyPassword } from './passwords.js';

const USER_SQL = `SELECT id, m365_oid, email, username, password_hash, display_name, role, reviewer_dept, status, last_login_at
                    FROM users WHERE m365_oid = ?`;
const STALE_MS = 5 * 60 * 1000;
const localUser = (user) => ({
  id: user.id,
  username: user.username,
  email: user.email,
  displayName: user.display_name,
  role: user.role,
  reviewerDept: user.reviewer_dept,
});

// A stable uuid-shaped id for dev-mode users, so the same email is the same row.
const devOid = (email) => {
  const h = createHash('sha256').update(`dev:${email}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};

// `jwks` is injectable so tests can sign tokens with a local key.
export function createAuth({ config, db, jwks: injected }) {
  const jwks =
    injected ||
    (config.authMode === 'm365'
      ? createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${config.tenantId}/discovery/v2.0/keys`))
      : null);

  async function identityFromRequest(req) {
    if (config.authMode === 'dev') {
      const email = String(req.get('x-dev-email') || '').trim().toLowerCase();
      if (!email) throw new HttpError(401, 'Dev mode: send an X-Dev-Email header.');
      return {
        oid: devOid(email),
        tid: '00000000-0000-0000-0000-000000000000',
        email,
        name: String(req.get('x-dev-name') || email).trim(),
      };
    }

    if (config.authMode === 'password') {
      const header = req.get('authorization') || '';
      const token = header.startsWith('Bearer ') ? header.slice(7) : '';
      if (!token) throw new HttpError(401, 'Sign in with your username and password first.');
      let payload;
      try {
        ({ payload } = await jwtVerify(token, new TextEncoder().encode(config.tokenSecret), {
          issuer: 'design-flow-api',
          audience: 'design-flow',
        }));
      } catch {
        throw new HttpError(401, 'Your sign-in is invalid or has expired. Sign in again.');
      }
      if (!payload.sub || !/^\d+$/.test(payload.sub)) {
        throw new HttpError(401, 'Your sign-in is invalid or has expired. Sign in again.');
      }
      const user = await db.one(
        `SELECT id, username, email, display_name, role, reviewer_dept, status, last_login_at
           FROM users WHERE id = ?`,
        [payload.sub]
      );
      if (!user || user.status !== 'active') {
        throw new HttpError(401, 'This account is unavailable. Sign in again or contact an administrator.');
      }
      return { account: user };
    }

    const header = req.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw new HttpError(401, 'Sign in with Microsoft 365 first.');

    let payload;
    try {
      ({ payload } = await jwtVerify(token, jwks, {
        issuer: `https://login.microsoftonline.com/${config.tenantId}/v2.0`,
        // v2 access tokens carry the bare client id; some setups use the api:// form.
        audience: [config.apiClientId, `api://${config.apiClientId}`],
      }));
    } catch {
      throw new HttpError(401, 'Your sign-in is invalid or has expired. Sign in again.');
    }
    // The tid check is belt and braces on top of the tenant-specific issuer.
    if (payload.tid !== config.tenantId || !payload.oid) {
      throw new HttpError(401, 'This account does not belong to the company tenant.');
    }
    return {
      oid: payload.oid,
      tid: payload.tid,
      email: String(payload.preferred_username || payload.email || payload.upn || '').toLowerCase(),
      name: payload.name || payload.preferred_username || '',
    };
  }

  // First sign-in creates the row; later requests only touch it when something
  // changed or the last-login stamp is stale, so reads don't each cost a write.
  async function ensureUser(identity) {
    const displayName = identity.name || identity.email || identity.oid;
    let user = await db.one(USER_SQL, [identity.oid]);

    if (!user) {
      await db.query(
        `INSERT INTO users (m365_oid, tenant_id, email, display_name, last_login_at)
         VALUES (?, ?, ?, ?, NOW(3)) ON DUPLICATE KEY UPDATE id = id`,
        [identity.oid, identity.tid, identity.email, displayName]
      );
      user = await db.one(USER_SQL, [identity.oid]);
    } else if (
      user.email !== identity.email ||
      user.display_name !== displayName ||
      !user.last_login_at ||
      Date.now() - new Date(user.last_login_at).getTime() > STALE_MS
    ) {
      await db.query('UPDATE users SET email = ?, display_name = ?, last_login_at = NOW(3) WHERE id = ?', [
        identity.email,
        displayName,
        user.id,
      ]);
      user = await db.one(USER_SQL, [identity.oid]);
    }

    if (user.role !== ADMIN && config.bootstrapAdmins.includes(user.email)) {
      user = await bootstrapAdmin(user);
    }
    return user;
  }

  // Nobody can grant roles until one admin exists. While there is none, a
  // listed bootstrap email is promoted on sign-in; afterwards this never fires.
  async function bootstrapAdmin(user) {
    await db.tx(async (t) => {
      const row = await t.one(`SELECT COUNT(*) AS n FROM users WHERE role = ? AND status = 'active' FOR UPDATE`, [ADMIN]);
      if (Number(row.n) > 0) return;
      await t.query('UPDATE users SET role = ?, reviewer_dept = NULL WHERE id = ?', [ADMIN, user.id]);
      await t.query(`INSERT INTO role_assignments (user_id, granted_by, role, note) VALUES (?, ?, ?, 'bootstrap')`, [
        user.id,
        user.id,
        ADMIN,
      ]);
    });
    return db.one(USER_SQL, [user.m365_oid]);
  }

  async function authenticate(req, res, next) {
    try {
      const identity = await identityFromRequest(req);
      const user = identity.account || await ensureUser(identity);
      if (user.status !== 'active') throw new HttpError(403, 'This account has been disabled. Ask an administrator.');
      req.user = localUser(user);
      next();
    } catch (e) {
      next(e);
    }
  }

  const requireRole = (...roles) => (req, res, next) =>
    roles.includes(req.user?.role) ? next() : next(new HttpError(403, 'You do not have permission to do that.'));

  async function login({ username, password }) {
    if (config.authMode !== 'password') throw new HttpError(404, 'Username and password sign-in is not enabled.');
    const normalizedUsername =
      typeof username === 'string' && username.length <= 255 ? username.trim().toLowerCase() : '';
    const user = normalizedUsername
      ? await db.one(
          `SELECT id, username, email, password_hash, display_name, role, reviewer_dept, status
             FROM users WHERE username = ?`,
          [normalizedUsername]
        )
      : null;
    const candidatePassword =
      typeof password === 'string' && password.length <= 128 ? password : '';
    const valid = await verifyPassword(candidatePassword, user?.password_hash);
    if (!user || !valid || user.status !== 'active') {
      throw new HttpError(401, 'Invalid username or password.');
    }
    await db.query('UPDATE users SET last_login_at = NOW(3) WHERE id = ?', [user.id]);
    const token = await new SignJWT({})
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(String(user.id))
      .setIssuer('design-flow-api')
      .setAudience('design-flow')
      .setIssuedAt()
      .setExpirationTime('8h')
      .sign(new TextEncoder().encode(config.tokenSecret));
    return { token, user: localUser(user) };
  }

  async function createInitialAdmin() {
    if (config.authMode !== 'password') return;
    const activeAdmin = await db.one(
      "SELECT id FROM users WHERE role = ? AND status = 'active' LIMIT 1",
      [ADMIN]
    );
    if (activeAdmin) return;
    if (!config.bootstrapAdminUsername || !config.bootstrapAdminPassword) {
      throw new Error('No active System Admin exists. Set BOOTSTRAP_ADMIN_USERNAME and BOOTSTRAP_ADMIN_PASSWORD in the root .env to create one.');
    }
    const existing = await db.one('SELECT id FROM users WHERE username = ?', [config.bootstrapAdminUsername]);
    if (existing) {
      throw new Error('The bootstrap username already exists but no active System Admin exists. Enable/promote an admin account or choose a different bootstrap username.');
    }

    const passwordHash = await hashPassword(config.bootstrapAdminPassword);
    await db.tx(async (t) => {
      const result = await t.query(
        `INSERT INTO users (username, email, display_name, role, status, password_hash, last_login_at)
         VALUES (?, ?, ?, ?, 'active', ?, NOW(3))`,
        [
          config.bootstrapAdminUsername,
          config.bootstrapAdminUsername,
          config.bootstrapAdminDisplayName,
          ADMIN,
          passwordHash,
        ]
      );
      await t.query(
        "INSERT INTO role_assignments (user_id, granted_by, role, note) VALUES (?, ?, ?, 'initial password-auth bootstrap')",
        [result.insertId, result.insertId, ADMIN]
      );
    });
    console.log(`Created the initial System Admin account "${config.bootstrapAdminUsername}". Remove bootstrap credentials from the root .env.`);
  }

  return { authenticate, requireRole, login, createInitialAdmin };
}
