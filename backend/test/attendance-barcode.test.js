const test = require('node:test');
const assert = require('node:assert/strict');
const bwipjs = require('bwip-js');
const { encodeAttendanceCode, parseAttendanceCode } = require('../attendance-barcode');

test('compact code is ASCII digits only and round-trips', () => {
  const code = encodeAttendanceCode(12, 'ה', '1', '2026-12-17');
  assert.equal(code, 'A00120501261217');
  assert.match(code, /^[\x20-\x7e]+$/);
  assert.deepEqual(parseAttendanceCode(code), { teacherId: 12, classYear: 'ה', classParallel: '1', date: '2026-12-17' });
  assert.deepEqual(parseAttendanceCode(encodeAttendanceCode(345, 'ו', '12', '2027-01-03')),
    { teacherId: 345, classYear: 'ו', classParallel: '12', date: '2027-01-03' });
});

test('a scanner typing in a Hebrew keyboard layout (ש instead of A) still works', () => {
  assert.equal(parseAttendanceCode('ש00120501261217').classYear, 'ה');
  assert.equal(parseAttendanceCode(' a00120501261217 ').teacherId, 12);
});

test('old printed codes still parse; a garbled Hebrew year is left for the schedule lookup', () => {
  assert.deepEqual(parseAttendanceCode('ATT-T12-ה1-2026-12-17'), { teacherId: 12, classYear: 'ה', classParallel: '1', date: '2026-12-17' });
  assert.deepEqual(parseAttendanceCode('ATT-T12-×1-2026-12-17'), { teacherId: 12, classYear: null, classParallel: '1', date: '2026-12-17' });
  assert.equal(parseAttendanceCode('ATT-T12-ה1-2026-13-40'), null);
  assert.equal(parseAttendanceCode('A0012990126121'), null);
  assert.equal(parseAttendanceCode('STU-123'), null);
});

test('values that do not fit the compact format fall back to the old format', () => {
  assert.equal(encodeAttendanceCode(12, 'ה', 'א', '2026-12-17'), 'ATT-T12-הא-2026-12-17');
  assert.equal(encodeAttendanceCode(12345, 'ה', '1', '2026-12-17'), 'ATT-T12345-ה1-2026-12-17');
});

test('the compact barcode is about half as wide as the old one', async () => {
  const width = async text => (await bwipjs.toBuffer({ bcid: 'code128', text, scale: 1, height: 10 })).readUInt32BE(16);
  const oldWidth = await width('ATT-T12-ה1-2026-12-17');
  const newWidth = await width(encodeAttendanceCode(12, 'ה', '1', '2026-12-17'));
  assert.ok(newWidth < oldWidth * 0.55, `${newWidth} vs ${oldWidth}`);
});
