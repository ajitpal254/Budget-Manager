const Session = require('../models/Session');
const User = require('../models/User');
const { hashToken } = require('../lib/tokens');
const logger = require('../lib/logger');

// Helper to manually parse cookies
const parseCookies = (cookieHeader) => {
  const cookies = Object.create(null); // no prototype: cookie names are attacker-controlled
  if (cookieHeader) {
    cookieHeader.split(';').forEach(cookie => {
      const parts = cookie.split('=');
      const name = parts[0].trim();
      const val = (parts.slice(1).join('=') || '').trim();
      cookies[name] = val;
    });
  }
  return cookies;
};

// 1. Rate Limiting Middleware (IP-based, in-memory)
// NOTE: requires `app.set('trust proxy', ...)` (set in server.js) so req.ip is
// the real client IP behind the reverse proxy.
// Each limiter owns its own store: sharing one made the strict login limit
// count every API call from the IP. A sweep evicts idle IPs so the store
// cannot grow without bound.
// shortcut: per-process memory, resets on restart and is not shared across
// instances; move to Mongo/Redis if the app ever runs more than one instance.
// keyFn(req) overrides the default per-IP key; returning null skips limiting.
const rateLimitMiddleware = (limit = 150, windowMs = 15 * 60 * 1000, keyFn) => {
  const store = new Map(); // ip -> [timestamps]
  setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, hits] of store) {
      if (!hits.length || hits[hits.length - 1] < cutoff) store.delete(ip);
    }
  }, Math.min(windowMs, 60 * 1000)).unref();

  return (req, res, next) => {
    const ip = keyFn ? keyFn(req) : (req.ip || req.socket.remoteAddress);
    if (ip === null) return next();
    const now = Date.now();
    const hits = (store.get(ip) || []).filter(t => now - t < windowMs);
    if (hits.length >= limit) {
      store.set(ip, hits);
      return res.status(429).json({ error: 'Too many requests. Please try again later.' });
    }
    hits.push(now);
    store.set(ip, hits);
    next();
  };
};

// 2. CSRF Verification Middleware (Double Submit Cookie validation)
const csrfMiddleware = (req, res, next) => {
  // Ensure cookies are parsed
  if (!req.cookies) {
    req.cookies = parseCookies(req.headers.cookie);
  }

  // Safe HTTP methods do not require CSRF token checks
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    return next();
  }

  const csrfTokenCookie = req.cookies['csrfToken'];
  const csrfTokenHeader = req.headers['x-csrf-token'];

  if (!csrfTokenCookie || !csrfTokenHeader || csrfTokenCookie !== csrfTokenHeader) {
    return res.status(403).json({ error: 'CSRF token validation failed.' });
  }

  next();
};

// 3. User Session Authentication Middleware
const authMiddleware = async (req, res, next) => {
  try {
    if (!req.cookies) {
      req.cookies = parseCookies(req.headers.cookie);
    }

    const token = req.cookies['sessionToken'];
    if (!token) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const session = await Session.findOne({ token: hashToken(token) });
    if (!session || session.expiresAt < new Date()) {
      if (session) await Session.deleteOne({ _id: session._id });
      return res.status(401).json({ error: 'Session expired or invalid.' });
    }

    const user = await User.findById(session.userId).select('-passwordHash -passwordSalt');
    if (!user) {
      return res.status(401).json({ error: 'User does not exist.' });
    }

    req.user = user;
    req.session = session;
    next();
  } catch (err) {
    (req.log || logger).error({ err }, 'Auth middleware error');
    res.status(500).json({ error: 'An error occurred during authentication.' });
  }
};

module.exports = {
  authMiddleware,
  csrfMiddleware,
  rateLimitMiddleware,
  parseCookies
};
