const logger = require('../lib/logger');

// Express central error handler.
// NOTE: the { error: string } response shape is a contract — the frontend
// reads data.error as a string for toasts. Never leak stacks/internals.
const errorHandler = (err, req, res, _next) => {
  // Bad client input is a 4xx, not a server fault.
  if (err && err.name === 'ValidationError') {
    const msg = Object.values(err.errors || {}).map(e => e.message).join('. ');
    return res.status(400).json({ error: msg || 'Invalid input.' });
  }
  if (err && err.name === 'CastError') {
    // Malformed :id cannot match any document.
    return res.status(err.path === '_id' ? 404 : 400)
      .json({ error: err.path === '_id' ? 'Not found.' : 'Invalid input format.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Malformed JSON body.' });
  }
  (req.log || logger).error(
    { err, method: req.method, url: req.originalUrl || req.url },
    'Unhandled server error'
  );
  res.status(500).json({ error: 'An internal server error occurred.' });
};

module.exports = errorHandler;
