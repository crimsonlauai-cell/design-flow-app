// Hosts the API and the built website under PM2.
//   npm run build            (leave VITE_API_URL empty so the site calls /designapi on its own address)
//   pm2 start ecosystem.config.cjs
//   pm2 save
// Ports: API = PORT in .env (default 8787), website = WEB_PORT (default 5175).
const path = require('node:path');

const WEB_PORT = process.env.WEB_PORT || '5175';

module.exports = {
  apps: [
    {
      name: 'design-flow-api',
      cwd: path.join(__dirname, 'server'),
      script: 'src/index.js',
      env: { NODE_ENV: 'production' },
      time: true,
      max_restarts: 10,
      min_uptime: '10s',
    },
    {
      // Serves ./dist and forwards /designapi to the API (see vite.config.js).
      name: 'design-flow-web',
      cwd: __dirname,
      script: 'node_modules/vite/bin/vite.js',
      args: `preview --host 0.0.0.0 --port ${WEB_PORT} --strictPort`,
      env: { NODE_ENV: 'production' },
      time: true,
      max_restarts: 10,
      min_uptime: '10s',
    },
  ],
};
