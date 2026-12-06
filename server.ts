import express from 'express';
import fs from 'fs';
import path from 'path';
import { createApp } from './server/app.js';
import { startInProcessSchedulerIfEnabled } from './server/services/pricingAgent/scheduler.js';

const PORT = Number(process.env.PORT) || 3000;

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[MANIFOLD Server] Active on http://0.0.0.0:${PORT}`);
    startInProcessSchedulerIfEnabled();
  });
}

startServer().catch((err) => {
  console.error('[MANIFOLD Server] Fatal error:', err);
  process.exit(1);
});
