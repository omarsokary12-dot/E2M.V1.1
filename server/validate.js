// Input validation helpers. Every route validates before touching the database.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>"'()\\]+@[^\s@<>"'()\\]+\.[^\s@<>"'()\\]{2,}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const isUuid = (v) => typeof v === 'string' && UUID.test(v);
const isEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL.test(v);

// Rejects impossible dates such as 2026-02-31. Date.parse would silently normalise them.
function isRealDate(v) {
  if (typeof v !== 'string') return false;
  const m = DATE.exec(v);
  if (!m) return false;
  const y = Number(m[1]); const mo = Number(m[2]); const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function text(v, { min = 0, max = 10000, field = 'Value' } = {}) {
  if (typeof v !== 'string') throw bad(`${field} must be text.`);
  const t = v.trim();
  if (t.length < min) throw bad(min === 1 ? `${field} is required.` : `${field} must be at least ${min} characters.`);
  if (t.length > max) throw bad(`${field} must be ${max} characters or fewer.`);
  return t;
}

function optionalDate(v, field = 'Date') {
  if (v === null || v === undefined || v === '') return null;
  if (!isRealDate(v)) throw bad(`${field} must be a real calendar date (YYYY-MM-DD).`);
  return v;
}

function uuidOrThrow(v, field = 'Id') {
  if (!isUuid(v)) throw bad(`${field} is invalid.`);
  return v;
}

function uuidList(v, max = 50) {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw bad('Assignees must be a list.');
  if (v.length > max) throw bad(`At most ${max} people can be assigned.`);
  for (const x of v) if (!isUuid(x)) throw bad('One of the selected people is invalid.');
  return [...new Set(v)];
}

const { ApiError } = require('./supabase');
function bad(message) {
  return new ApiError(400, message);
}

function pick(body, allowed) {
  const out = {};
  for (const k of allowed) if (body && Object.prototype.hasOwnProperty.call(body, k)) out[k] = body[k];
  return out;
}

module.exports = { isUuid, isEmail, isRealDate, text, optionalDate, uuidOrThrow, uuidList, pick, bad };
