import express from 'express';
import cors from 'cors';
import { createAuth } from './auth.js';
import { errorHandler } from './http.js';
import { stateRoutes } from './routes/state.js';
import { adminRoutes } from './routes/admin.js';
import { projectRoutes } from './routes/projects.js';
import { fileRoutes } from './routes/files.js';
import { createNextcloud } from './nextcloud.js';

// URL prefix for every backend route; the frontend (src/lib/api.js) and the proxy (vite.config.js) must match.
const API = '/designapi';

export function createApp({ config, db, jwks }) {
  const app = express();
  const loginAttempts = new Map();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Dev-Email', 'X-Dev-Name'],
      exposedHeaders: ['Content-Disposition'],
    })
  );
  app.use(express.json({ limit: '20mb' }));

  const auth = createAuth({ config, db, jwks });

  app.post(`${API}/auth/login`, async (req, res) => {
    const now = Date.now();
    for (const [ip, attempt] of loginAttempts) {
      if (now - attempt.startedAt >= 15 * 60 * 1000) loginAttempts.delete(ip);
    }
    const ip = req.ip;
    const attempt = loginAttempts.get(ip);
    if (attempt && attempt.count >= 10 && now - attempt.startedAt < 15 * 60 * 1000) {
      res.set('Retry-After', String(Math.ceil((15 * 60 * 1000 - (now - attempt.startedAt)) / 1000)));
      return res.status(429).json({ error: 'Too many sign-in attempts. Wait 15 minutes and try again.' });
    }
    try {
      const result = await auth.login(req.body || {});
      loginAttempts.delete(ip);
      res.json(result);
    } catch (error) {
      if (error.status === 401) {
        loginAttempts.set(ip, {
          startedAt: attempt?.startedAt || now,
          count: (attempt?.count || 0) + 1,
        });
      }
      throw error;
    }
  });

  // Unauthenticated, so a load balancer can probe it.
  app.get(`${API}/health`, async (req, res) => {
    try {
      await db.one('SELECT 1 AS ok');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use(API, auth.authenticate);

  app.get(`${API}/me`, (req, res) => res.json({ user: req.user }));
  app.use(API, stateRoutes({ db }));
  app.use(API, projectRoutes({ db }));
  app.use(API, fileRoutes({ nextcloud: config.nextcloud ? createNextcloud(config.nextcloud) : null }));
  app.use(`${API}/admin`, adminRoutes({ db, auth }));

  app.use(API, (req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(errorHandler);
  return app;
}
