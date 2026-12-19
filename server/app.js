const path = require('path');
const express = require('express');
const { securityHeaders, requestId, csrfGuard, apiNoStore, requestLog } = require('./security/headers');
const { limitMiddleware, LIMITS, ip } = require('./security/rate-limit');
const { parseTrustProxy } = require('./config');
const { notFound, errorHandler } = require('./errors');
const { envelope } = require('./api-v1/envelope');

const LARGE_PATHS = [
  /^\/api\/profile\/avatar$/, /^\/api\/auth\/signup$/,
  /^\/api\/tasks\/[^/]+\/evidence\/file$/,
  /^\/api\/v1\/me\/avatar$/, /^\/api\/v1\/auth\/signup$/,
  /^\/api\/v1\/tasks\/[^/]+\/attachments$/,
  /^\/api\/v1\/conversations\/[^/]+\/attachments$/,
];

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('etag', false);
  app.set('trust proxy', parseTrustProxy());
  app.use(requestId, requestLog, securityHeaders, apiNoStore);
  app.use('/api/v1', envelope);

  // Reject cross-site mutations and cheaply rate-limit before JSON/multipart/base64 parsing.
  app.use(csrfGuard);
  app.use('/api', limitMiddleware(LIMITS.general, ip));

  // Small JSON bodies everywhere. Base64 evidence needs headroom for 5 MB bytes + encoding overhead.
  const small = express.json({ limit: '64kb', strict: true });
  const photo = express.json({ limit: '3mb', strict: true });
  const evidence = express.json({ limit: '7mb', strict: true });
  const isEvidence = (req) => /^\/api\/tasks\/[^/]+\/evidence\/file$/.test(req.path);
  const isLarge = (req) => LARGE_PATHS.some((re) => re.test(req.path));
  app.use((req, res, next) => (isEvidence(req) ? evidence : isLarge(req) ? photo : small)(req, res, next));

  const system = require('./routes/system');
  app.use('/api', system.router);
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api/profile', require('./routes/profile'));
  app.use('/api/workspace', require('./routes/workspace'));
  app.use('/api/tasks', require('./routes/tasks'));
  app.use('/api/messages', require('./routes/messages'));
  app.use('/api/notifications', require('./routes/notifications'));
  app.use('/api/analytics', require('./routes/analytics'));
  app.use('/api/ai', require('./routes/ai'));
  const admin = require('./routes/admin');
  app.use('/api/admin', admin.router);
  app.use('/api/v1', require('./api-v1').router);
  app.use('/api', notFound);

  const fs = require('fs');
  const { appConfig } = require('./config');
  const { requireSession } = require('./session');
  const PUBLIC_DIR = path.join(__dirname, '..', 'public');
  // The static admin page itself is protected; API routes independently repeat the same server-side guard.
  app.get('/admin.html', requireSession, admin.requireAdmin, (req, res, next) => {
    fs.readFile(path.join(PUBLIC_DIR, 'admin.html'), 'utf8', (err, html) => {
      if (err) return next(err);
      res.type('html').send(html.split('__APP_ORIGIN__').join(appConfig().origin));
    });
  });
  app.get(/^\/(?:[a-z0-9-]+\.html)?$/, (req, res, next) => {
    const name = req.path === '/' ? 'index.html' : req.path.slice(1);
    const file = path.join(PUBLIC_DIR, name);
    if (!file.startsWith(PUBLIC_DIR + path.sep) || !fs.existsSync(file)) return next();
    fs.readFile(file, 'utf8', (err, html) => {
      if (err) return next(err);
      res.type('html').send(html.split('__APP_ORIGIN__').join(appConfig().origin));
    });
  });
  app.use(express.static(PUBLIC_DIR, { extensions: ['html'], dotfiles: 'ignore', index: 'index.html' }));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp, LARGE_PATHS };
