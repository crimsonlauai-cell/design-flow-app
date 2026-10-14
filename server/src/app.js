import express from 'express';
import cors from 'cors';
import { createAuth } from './auth.js';
import { errorHandler } from './http.js';
import { stateRoutes } from './routes/state.js';
import { adminRoutes } from './routes/admin.js';

export function createApp({ config, db, jwks }) {
  const app = express();
  app.disable('x-powered-by');
  app.use(
    cors({
      origin: config.corsOrigins,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Dev-Email', 'X-Dev-Name'],
    })
  );
  app.use(express.json({ limit: '20mb' }));

  const auth = createAuth({ config, db, jwks });

  // Unauthenticated, so a load balancer can probe it.
  app.get('/api/health', async (req, res) => {
    try {
      await db.one('SELECT 1 AS ok');
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });

  app.use('/api', auth.authenticate);

  app.get('/api/me', (req, res) => res.json({ user: req.user }));
  app.use('/api', stateRoutes({ db }));
  app.use('/api/admin', adminRoutes({ db, auth }));

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use(errorHandler);
  return app;
}
