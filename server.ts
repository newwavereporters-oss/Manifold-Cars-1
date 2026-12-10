import express from 'express';
import fs from 'fs';
import path from 'path';
import { createApp } from './server/app.js';
import { loadBaseIndexHtml, resolveSeoAndHtmlForRequest } from './server/routes/seo.js';
import { startInProcessSchedulerIfEnabled } from './server/services/pricingAgent/scheduler.js';

const PORT = Number(process.env.PORT) || 3000;

function isHtmlPageRequest(req: express.Request): boolean {
  if (req.method !== 'GET') return false;
  const p = req.path || '/';
  if (
    p.startsWith('/api/') ||
    p === '/api' ||
    p.startsWith('/@') ||
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/') ||
    p === '/robots.txt' ||
    /^\/sitemap(?:-[a-z0-9-]+)?\.xml$/i.test(p)
  ) {
    return false;
  }
  if (/\.[a-z0-9]{1,8}$/i.test(p)) {
    return false;
  }
  const accept = String(req.headers.accept || '');
  return !accept || accept.includes('text/html') || accept.includes('*/*');
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.use(async (req, res, next) => {
      if (!isHtmlPageRequest(req)) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawTemplate = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawTemplate);
        const rendered = await resolveSeoAndHtmlForRequest(req.originalUrl, transformed);
        res.status(rendered.status).set({ 'Content-Type': 'text/html; charset=utf-8' }).end(rendered.html);
      } catch (err) {
        next(err);
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath, { index: false }));
      app.get('*', async (req, res, next) => {
        if (!isHtmlPageRequest(req)) {
          next();
          return;
        }
        try {
          const baseHtml = loadBaseIndexHtml();
          const rendered = await resolveSeoAndHtmlForRequest(req.originalUrl, baseHtml);
          res
            .status(rendered.status)
            .set({ 'Content-Type': 'text/html; charset=utf-8' })
            .end(rendered.html);
        } catch (err) {
          next(err);
        }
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
