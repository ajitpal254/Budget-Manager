// Serves the OCR engine from our own origin so scanning works without a
// third-party CDN and the CSP can stay at 'self'.
//
//   /ocr/worker.min.js    tesseract.js web worker
//   /ocr/core/*           tesseract.js-core wasm builds (the worker picks one)
//   /ocr/lang/*           English language data (eng.traineddata.gz)
//
// The files come from node_modules, so nothing large is committed. The worker
// and core must match the tesseract.js the frontend bundles; a test pins the
// two package.json versions together.

const path = require('path');
const express = require('express');

const packageDir = (name, resolveFrom = require) =>
  path.dirname(resolveFrom.resolve(`${name}/package.json`));

const WEEK_SECONDS = 7 * 24 * 60 * 60;

const ocrAssets = () => {
  const tesseractDir = packageDir('tesseract.js');
  // tesseract.js-core is tesseract.js's own dependency: resolve it from there.
  const coreDir = packageDir('tesseract.js-core', { resolve: (id) => require.resolve(id, { paths: [tesseractDir] }) });
  const langDir = path.join(packageDir('@tesseract.js-data/eng'), '4.0.0_best_int');

  const options = { index: false, dotfiles: 'ignore', maxAge: WEEK_SECONDS * 1000 };
  const router = express.Router();
  router.use('/core', express.static(coreDir, options));
  router.use('/lang', express.static(langDir, options));
  router.get('/worker.min.js', (req, res) => {
    res.set('Cache-Control', `public, max-age=${WEEK_SECONDS}`);
    res.sendFile(path.join(tesseractDir, 'dist', 'worker.min.js'));
  });
  // A missing engine file must be a real 404, not the SPA's index.html, which
  // the worker would try (and fail) to run as script.
  router.use((req, res) => res.sendStatus(404));
  return router;
};

module.exports = { ocrAssets };
