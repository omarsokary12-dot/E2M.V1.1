// Image validation for profile photos: MIME allow-list, size cap, and magic-byte check (no disguised files).
const crypto = require('crypto');
const { ApiError } = require('./supabase');

const MAX_BYTES = 2 * 1024 * 1024;
const TYPES = {
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': { ext: 'png', magic: (b) => b.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/webp': { ext: 'webp', magic: (b) => b.slice(0, 4).toString('latin1') === 'RIFF' && b.slice(8, 12).toString('latin1') === 'WEBP' },
};

function parseAvatar(dataUrl) {
  if (typeof dataUrl !== 'string') throw new ApiError(400, 'A profile photo is required.');
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) throw new ApiError(400, 'Upload a JPG, PNG or WebP profile photo.');
  if (m[2].length > Math.ceil((MAX_BYTES * 4) / 3) + 4) throw new ApiError(400, 'The profile photo must be 2 MB or smaller.');
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.toString('base64') !== m[2]) throw new ApiError(400, 'The profile photo encoding is invalid.');
  if (bytes.length === 0) throw new ApiError(400, 'The profile photo is empty.');
  if (bytes.length > MAX_BYTES) throw new ApiError(400, 'The profile photo must be 2 MB or smaller.');
  const type = TYPES[m[1]];
  if (!type.magic(bytes)) throw new ApiError(400, 'That file is not a valid JPG, PNG or WebP image.');
  return { bytes, mime: m[1], ext: type.ext };
}

function normalizeInvite(raw) {
  return String(raw || '').replace(/\s+/g, '').toUpperCase();
}

function sha256Hex(s) {
  return crypto.createHash('sha256').update(s, 'utf8').digest('hex');
}

module.exports = { parseAvatar, normalizeInvite, sha256Hex, MAX_BYTES };

// Generic upload validation for task evidence: PDF or image, up to 5 MB, checked by magic bytes.
const EVIDENCE_TYPES = {
  'image/jpeg': { ext: 'jpg', magic: TYPES['image/jpeg'].magic },
  'image/png': { ext: 'png', magic: TYPES['image/png'].magic },
  'image/webp': { ext: 'webp', magic: TYPES['image/webp'].magic },
  'application/pdf': { ext: 'pdf', magic: (b) => b.slice(0, 5).toString('latin1') === '%PDF-' },
};
const EVIDENCE_MAX = 5 * 1024 * 1024;

function parseEvidence(dataUrl) {
  if (typeof dataUrl !== 'string') throw new ApiError(400, 'Choose a file to upload.');
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m || !EVIDENCE_TYPES[m[1]]) throw new ApiError(400, 'Upload a PDF, JPG, PNG or WebP file.');
  const bytes = Buffer.from(m[2], 'base64');
  if (bytes.toString('base64') !== m[2]) throw new ApiError(400, 'The file encoding is invalid.');
  if (!bytes.length) throw new ApiError(400, 'The file is empty.');
  if (bytes.length > EVIDENCE_MAX) throw new ApiError(400, 'Files must be 5 MB or smaller.');
  const type = EVIDENCE_TYPES[m[1]];
  if (!type.magic(bytes)) throw new ApiError(400, 'That file does not match its type. Upload a real PDF or image.');
  return { bytes, mime: m[1], ext: type.ext };
}

// Keeps only a safe display name: no folders, no control characters, no leading dots.
function safeFileName(name) {
  const base = String(name || 'evidence').split(/[\\/]/).pop().replace(/[\u0000-\u001F\u007F]/g, '').replace(/^\.+/, '').trim();
  return (base || 'evidence').slice(0, 180);
}

module.exports.parseEvidence = parseEvidence;
module.exports.safeFileName = safeFileName;
module.exports.EVIDENCE_MAX = EVIDENCE_MAX;
