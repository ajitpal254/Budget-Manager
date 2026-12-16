// Express app, built without side effects (no DB connection, no listen) so
// tests can import it. server.js wires it to MongoDB and a port.
const express = require('express');
const compression = require('compression');
const mongoose = require('mongoose');
const cors = require('cors');
const path = require('path');
const apiRoutes = require('./routes/api');
const { parseCookies, rateLimitMiddleware, csrfMiddleware } = require('./middleware/auth');
const { requestId, requestLog } = require('./middleware/requestLog');
const errorHandler = require('./middleware/errorHandler');

const app = express();
app.disable('x-powered-by'); // Don't leak the framework/version in response headers
// Render sits behind a reverse proxy: trust the first hop so req.ip is the
// real client IP (the rate limiter keys on it) instead of the proxy address.
// TRUST_PROXY = number of proxy hops in front of the app (default 1). Set 2
// when Netlify proxies /api to Render, otherwise every user shares one IP.
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
const PORT = process.env.PORT || 3000;

// Basic CORS setup - restrict to localhost and configured frontend origin
const allowedOrigins = [
  `http://127.0.0.1:${PORT}`,
  `http://localhost:${PORT}`
];
if (process.env.FRONTEND_URL) {
  allowedOrigins.push(process.env.FRONTEND_URL);
}
const corsOptions = {
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  allowedHeaders: ['Content-Type', 'x-csrf-token'], // Include CSRF header in CORS
  exposedHeaders: ['x-request-id'], // Let the frontend read the request ID for bug reports
  credentials: true // Allow session cookies over CORS
};
app.use(cors(corsOptions));

// Request ID + access logging, mounted first so every request is traced.
app.use(requestId);
app.use(requestLog);

// Manually parse cookies globally before routes are handled
app.use((req, res, next) => {
  req.cookies = parseCookies(req.headers.cookie);
  next();
});

// Request body parsers with limit configuration to prevent DoS
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ limit: '1mb', extended: true }));

// Implement security headers middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  // Authenticated API data must never sit in shared/browser caches.
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  res.setHeader('Content-Security-Policy', 
    "default-src 'self'; " +
    "script-src 'self' https://cdn.jsdelivr.net; " + // tesseract.js OCR core (lazy-loaded)
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; " + // Google fonts style
    "font-src 'self' https://fonts.gstatic.com; " +
    "img-src 'self' data:; " +
    "connect-src 'self' https://cdn.jsdelivr.net; " + // tesseract.js language data
    "worker-src 'self' blob:;" // tesseract.js OCR runs in a blob worker
  );
  next();
});

// gzip/deflate responses (JSON, JS, CSS, HTML) — meaningful on slow mobile
// connections. Mounted before the static file server so every response
// benefits.
// Serve frontend static assets from 'public' directory
app.use(compression());
app.use(express.static(path.join(__dirname, 'public')));

// Liveness probe for the host (Render health checks, uptime monitors).
// Intentionally before the rate limiter so monitoring never gets throttled.
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    uptime: Math.round(process.uptime()),
    db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
    version: process.env.npm_package_version || null
  });
});

// Secure API routes with rate limiter and CSRF middlewares
app.use('/api', rateLimitMiddleware());
app.use('/api', csrfMiddleware);
app.use('/api', apiRoutes);

// Catch-all route to serve the SPA
// NOTE: Express 5 requires named wildcards — bare '*' throws a PathError.
app.get('/*splat', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Express Central Error Handler
// NOTE: the { error: string } response shape is a contract — the frontend
// reads data.error as a string for toasts. Never leak stacks/internals.
app.use(errorHandler);

module.exports = app;
