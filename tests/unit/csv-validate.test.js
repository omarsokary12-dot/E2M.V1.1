const { test } = require('node:test');
const assert = require('node:assert/strict');
const { toCsv, cell, neutralize } = require('../../server/csv');
const { isRealDate, isEmail, isUuid, text } = require('../../server/validate');
const { parseAvatar, parseEvidence } = require('../../server/avatar');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

for (const [i, payload] of ['=1+1', '+SUM(A1)', '-2+3', '@cmd', '|calc', '%cmd'].entries()) {
  test(`CSV-A-${String(i + 1).padStart(2, '0')} formula prefix ${JSON.stringify(payload)} is neutralised`, () => {
    assert.equal(neutralize(payload), "'" + payload);
  });
}
for (const [i, payload] of [' =1+1', '\t=cmd', '\u0000=1', '\u200B=2', '\u00A0-3', '\r\n=calc', '\u3000@x'].entries()) {
  test(`CSV-B-${String(i + 1).padStart(2, '0')} formula after whitespace or control prefix is neutralised`, () => {
    assert.equal(cell(payload).replace(/^"/, '').startsWith("'"), true, JSON.stringify(payload));
  });
}
for (const [i, value] of ['plain text', 'Quarterly report', '123', 'hello=world', 'a,b', 'say "hi"', 'line1\nline2'].entries()) {
  test(`CSV-C-${String(i + 1).padStart(2, '0')} ordinary value ${JSON.stringify(value)} is not altered beyond CSV quoting`, () => {
    const out = cell(value);
    assert.equal(out.startsWith("'"), false);
  });
}
test('CSV-C-08 commas, quotes and newlines are quoted and quotes doubled', () => {
  assert.equal(cell('a,"b"\nc'), '"a,""b""\nc"');
});
test('CSV-C-09 CSV output starts with a UTF-8 BOM so spreadsheets read Arabic correctly', () => {
  assert.equal(toCsv(['a'], [{ a: 'x' }]).charCodeAt(0), 0xfeff);
});
test('CSV-C-10 null and undefined become empty cells', () => {
  assert.equal(cell(null), '');
  assert.equal(cell(undefined), '');
});

for (const d of ['2026-02-28', '2024-02-29', '2026-12-31', '2026-01-01']) {
  test(`DATE-01 real calendar date ${d} is accepted`, () => assert.equal(isRealDate(d), true));
}
for (const d of ['2026-02-31', '2023-02-29', '2026-13-01', '2026-00-10', '2026-04-31', '2026-1-1', '31/12/2026', 'tomorrow', '2026-02-30']) {
  test(`DATE-02 impossible or malformed date ${d} is rejected`, () => assert.equal(isRealDate(d), false));
}
for (const e of ['a@b.co', 'first.last@company.example']) test(`EMAIL-01 accepts ${e}`, () => assert.equal(isEmail(e), true));
for (const e of ['a@', '@b.co', 'a b@c.co', 'x"@y.co', "x'@y.co", 'a@b']) test(`EMAIL-02 rejects ${JSON.stringify(e)}`, () => assert.equal(isEmail(e), false));
test('UUID-01 accepts a v4 UUID and rejects SQL-looking ids', () => {
  assert.equal(isUuid('123e4567-e89b-42d3-a456-426614174000'), true);
  assert.equal(isUuid("1' or '1'='1"), false);
});
test('TEXT-01 text() trims and enforces the limit', () => {
  assert.equal(text('  hi  ', { min: 1, max: 10 }), 'hi');
  assert.throws(() => text('x'.repeat(11), { max: 10 }));
});

test('AVATAR-01 a real PNG is accepted', () => assert.equal(parseAvatar(PNG).ext, 'png'));
test('AVATAR-02 a text file renamed to .png is rejected by its bytes', () => {
  const fake = 'data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64');
  assert.throws(() => parseAvatar(fake), /not a valid/);
});
test('AVATAR-03 an SVG (script-capable) is rejected by MIME allow-list', () => {
  assert.throws(() => parseAvatar('data:image/svg+xml;base64,PHN2Zz4='), /JPG, PNG or WebP/);
});
test('AVATAR-04 an oversized photo is rejected', () => {
  const big = Buffer.alloc(2 * 1024 * 1024 + 10, 1);
  big[0] = 0x89; big.write('PNG', 1);
  assert.throws(() => parseAvatar('data:image/png;base64,' + big.toString('base64')), /2 MB/);
});
test('AVATAR-05 a missing photo is rejected', () => assert.throws(() => parseAvatar(undefined), /required/));

test('AVATAR-06 non-canonical base64 photo input is rejected', () => {
  const encoded = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a]).toString('base64');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const pos = encoded.length - 3;
  const bad = encoded.slice(0, pos) + alphabet[(alphabet.indexOf(encoded[pos]) & 48) + 1] + encoded.slice(pos + 1);
  assert.throws(() => parseAvatar('data:image/png;base64,' + bad), /encoding is invalid/);
});
test('EVIDENCE-01 a real PDF signature is accepted', () => {
  const pdf = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.7\nsynthetic').toString('base64');
  assert.equal(parseEvidence(pdf).ext, 'pdf');
});
test('EVIDENCE-02 image MIME with mismatched bytes is rejected', () => {
  const bad = 'data:image/png;base64,' + Buffer.from('not a png').toString('base64');
  assert.throws(() => parseEvidence(bad), /does not match/);
});
test('EVIDENCE-03 non-canonical base64 evidence is rejected', () => {
  const encoded = Buffer.from('%PDF-1.').toString('base64');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const pos = encoded.length - 3;
  const bad = encoded.slice(0, pos) + alphabet[(alphabet.indexOf(encoded[pos]) & 48) + 1] + encoded.slice(pos + 1);
  assert.throws(() => parseEvidence('data:application/pdf;base64,' + bad), /encoding is invalid/);
});
