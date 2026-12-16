// Receipt upload validation shared by the upload route and the test suite.
//
// Receipts are photos, so only raster image types are accepted. SVG is
// deliberately excluded: the bytes are later served back with an image
// content-type, and an SVG carrying <script> would execute in the app's
// origin when viewed.

// 5 MB cap — keeps MongoDB documents small (Render's disk is ephemeral,
// so receipts live on the Transaction document itself).
const MAX_RECEIPT_BYTES = 5 * 1024 * 1024;

const ALLOWED_RECEIPT_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
]);

const isAllowedReceiptType = (mimetype) =>
  typeof mimetype === 'string' && ALLOWED_RECEIPT_TYPES.has(mimetype.toLowerCase());

const isWithinSizeLimit = (size) =>
  Number.isInteger(size) && size > 0 && size <= MAX_RECEIPT_BYTES;

// Real file signature must match the declared type: the client-supplied
// mimetype is attacker-controlled and is echoed back as Content-Type.
const hasValidSignature = (buf, mimetype) => {
  const t = String(mimetype).toLowerCase();
  const startsWith = (...b) => b.every((v, i) => buf[i] === v);
  if (t === 'image/jpeg') return startsWith(0xff, 0xd8, 0xff);
  if (t === 'image/png') return startsWith(0x89, 0x50, 0x4e, 0x47);
  if (t === 'image/gif') return startsWith(0x47, 0x49, 0x46, 0x38);
  if (t === 'image/webp') return buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  // HEIC/HEIF: ISO-BMFF 'ftyp' box at byte 4.
  return buf.length > 12 && buf.toString('ascii', 4, 8) === 'ftyp';
};

// Returns { ok: true } or { ok: false, status, error } for route use.
const validateReceiptUpload = (file) => {
  if (!file) {
    return { ok: false, status: 400, error: 'No receipt file was uploaded.' };
  }
  if (!isAllowedReceiptType(file.mimetype)) {
    return {
      ok: false,
      status: 400,
      error: 'Receipt must be a photo (JPEG, PNG, WebP, GIF, HEIC).',
    };
  }
  if (!isWithinSizeLimit(file.size)) {
    return {
      ok: false,
      status: 413,
      error: 'Receipt is too large. Maximum size is 5 MB.',
    };
  }
  // Only checked when the bytes are present (the route always has them).
  if (Buffer.isBuffer(file.buffer) && !hasValidSignature(file.buffer, file.mimetype)) {
    return { ok: false, status: 400, error: 'File contents do not match an image of that type.' };
  }
  return { ok: true };
};

module.exports = {
  hasValidSignature,
  MAX_RECEIPT_BYTES,
  ALLOWED_RECEIPT_TYPES,
  isAllowedReceiptType,
  isWithinSizeLimit,
  validateReceiptUpload,
};
