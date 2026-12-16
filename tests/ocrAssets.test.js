process.env.LOG_LEVEL = 'silent';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const request = require('supertest');
const app = require('../app');
const { CSP } = require('../lib/csp');

test('OCR engine files are served from our own origin', async () => {
  const worker = await request(app).get('/ocr/worker.min.js');
  assert.equal(worker.status, 200);
  assert.match(worker.headers['content-type'], /javascript/);
  assert.match(worker.headers['cache-control'], /max-age=\d+/);

  // The worker picks one of these builds; the default engine is LSTM-only.
  for (const variant of ['lstm', 'simd-lstm', 'relaxedsimd-lstm']) {
    const core = await request(app).get(`/ocr/core/tesseract-core-${variant}.wasm.js`);
    assert.equal(core.status, 200, variant);
  }

  const lang = await request(app).get('/ocr/lang/eng.traineddata.gz').buffer(true).parse((res, cb) => {
    const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.equal(lang.status, 200);
  assert.deepEqual([...lang.body.subarray(0, 2)], [0x1f, 0x8b]); // gzip magic: stored compressed, not re-encoded

  assert.equal((await request(app).get('/ocr/nope.txt')).status, 404);
});

test('the CSP allows no third-party script host and matches netlify.toml', async () => {
  assert.ok(!/jsdelivr/.test(CSP));
  assert.match(CSP, /script-src 'self' 'wasm-unsafe-eval'(;|$)/); // no unsafe-eval, no inline, no hosts
  const res = await request(app).get('/api/health');
  assert.equal(res.headers['content-security-policy'], CSP);
  const toml = fs.readFileSync(path.join(__dirname, '..', 'netlify.toml'), 'utf8');
  assert.ok(toml.includes(`Content-Security-Policy = "${CSP}"`), 'netlify.toml CSP must equal lib/csp.js');
});

test('the worker and the frontend bundle the same tesseract.js version', () => {
  const root = require('../package.json').dependencies['tesseract.js'];
  const front = require('../frontend/package.json').dependencies['tesseract.js'];
  assert.match(root, /^\d+\.\d+\.\d+$/, 'backend pin must be exact');
  assert.equal(root, front);
});
