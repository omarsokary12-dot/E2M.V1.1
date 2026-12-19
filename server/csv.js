// CSV building with spreadsheet formula-injection protection.
// Values that a spreadsheet would treat as a formula are prefixed with an apostrophe.
const LEADING_NOISE = /^[\s\u0000-\u001F\u007F\u00A0\u1680\u180E\u2000-\u200F\u2028-\u202F\u205F-\u206F\u3000\uFEFF]+/;
const DANGEROUS_START = /^[=+\-@|%]/;

function neutralize(value) {
  const s = String(value);
  const stripped = s.replace(LEADING_NOISE, '');
  if (stripped.length && DANGEROUS_START.test(stripped)) return "'" + s;
  if (/^[\t\r\n]/.test(s)) return "'" + s;
  return s;
}

function cell(value) {
  if (value === null || value === undefined) return '';
  let s = neutralize(typeof value === 'object' ? JSON.stringify(value) : String(value));
  s = s.replace(/\r\n?/g, '\n');
  if (/[",\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

function toCsv(headers, rows) {
  const lines = [headers.map(cell).join(',')];
  for (const row of rows) lines.push(headers.map((h) => cell(row[h])).join(','));
  return '\ufeff' + lines.join('\r\n') + '\r\n';
}

module.exports = { toCsv, cell, neutralize };
