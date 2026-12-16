// Content-Security-Policy shared by the API server and netlify.toml (a test
// keeps the two identical). Everything is same-origin: the OCR engine is
// served from /ocr (see lib/ocrAssets.js), so no third-party script hosts.
const CSP = [
  "default-src 'self'",
  // 'wasm-unsafe-eval' lets the OCR engine compile its WebAssembly module; it
  // does not permit eval() or inline scripts.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", // Google Fonts stylesheet
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "worker-src 'self' blob:", // tesseract.js runs in a worker started from a blob
  "frame-ancestors 'none'"
].join('; ');

module.exports = { CSP };
