require('dotenv').config({ quiet: true });

const express = require('express');
const cors = require('cors');

const SERVICES = {
  'campaign-code': [
    ['/api/auth', () => require('./services/auth/routes')],
    ['/api', () => require('./services/campaign-code/routes')]
  ],
  validation: [['/api', () => require('./services/validation/routes')]],
  reporting: [['/api', () => require('./services/reporting/routes')]]
};

function createApp(serviceNames = Object.keys(SERVICES)) {
  const app = express();

  app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} ${req.method} ${req.originalUrl}`);
    next();
  });

  const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:8080')
    .split(',')
    .map((origin) => origin.trim());
  app.use(cors({ origin: allowedOrigins, exposedHeaders: ['Content-Disposition'] }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  app.use((req, res, next) => {
    if (!req.is('application/json')) {
      req.body = {};
    } else if (Buffer.isBuffer(req.body) || typeof req.body === 'string') {
      const text = req.body.toString('utf8').trim();
      const decoded = /^[A-Za-z0-9+/=\s]+$/.test(text) && !text.startsWith('{')
        ? Buffer.from(text, 'base64').toString('utf8')
        : text;
      try {
        req.body = decoded ? JSON.parse(decoded) : {};
      } catch {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON.' }
        });
      }
    }
    if (req.body === undefined || req.body === null) req.body = {};
    next();
  });

  app.get('/', (req, res) => {
    res.status(200).json({ name: 'Promo Code Manager API', services: serviceNames });
  });

  app.get('/api/health', (req, res) => {
    let runtime = 'pc';
    if (process.env.AWS_LAMBDA_FUNCTION_NAME) runtime = 'lambda';
    else if (process.env.VERCEL) runtime = 'vercel';
    res.status(200).json({
      status: 'ok', environment: process.env.NODE_ENV || 'development', runtime, services: serviceNames
    });
  });

  for (const name of serviceNames) {
    for (const [path, loadRouter] of SERVICES[name]) app.use(path, loadRouter());
  }

  app.use((req, res) => {
    res.status(404).json({ error: { code: 'ROUTE_NOT_FOUND', message: 'Route not found.' } });
  });

  app.use((error, req, res, next) => {
    if (error.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Request body is not valid JSON.' } });
    }
    if (error.type === 'entity.too.large') {
      return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' } });
    }
    console.error(error);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' } });
  });

  return app;
}

module.exports = { createApp, SERVICES };
