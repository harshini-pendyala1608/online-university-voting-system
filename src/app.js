const path = require('path');
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const config = require('./config');
const { loadUser } = require('./middleware/auth');
const { AppError } = require('./utils/errors');

function buildSessionStore() {
  if (config.sessionStore === 'memory') return undefined; // express-session default MemoryStore (tests only)
  const MySQLStore = require('express-mysql-session')(session);
  return new MySQLStore({ ...config.db, createDatabaseTable: true, clearExpired: true });
}

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.isProduction) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
        },
      },
    })
  );
  app.use(express.json({ limit: '100kb' }));

  app.use(
    session({
      name: 'ouvs.sid',
      secret: config.sessionSecret,
      store: buildSessionStore(),
      resave: false,
      saveUninitialized: false,
      rolling: true,
      cookie: {
        httpOnly: true,
        sameSite: 'strict', // blocks cross-site form posts (CSRF) to the voting endpoints
        secure: config.isProduction,
        maxAge: 2 * 60 * 60 * 1000, // 2 hours of inactivity
      },
    })
  );
  app.use(loadUser);

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', require('./routes/auth.routes'));
  app.use('/api/elections', require('./routes/elections.routes'));
  app.use('/api/admin', require('./routes/admin.routes'));
  app.use('/api', (_req, _res, next) => next(new AppError(404, 'API route not found.', 'NOT_FOUND')));

  app.use('/vendor/chart.js', express.static(path.join(__dirname, '..', 'node_modules', 'chart.js', 'dist')));
  app.use(express.static(path.join(__dirname, '..', 'public'), { extensions: ['html'] }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message, code: err.code });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body.', code: 'BAD_JSON' });
    if (!config.isTest) console.error(err);
    res.status(500).json({ error: 'Something went wrong on our side. Please try again.', code: 'SERVER_ERROR' });
  });

  return app;
}

module.exports = { createApp };
