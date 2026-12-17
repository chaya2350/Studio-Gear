const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const bwipjs = require('bwip-js');
const { encodeCustomBarcode, parseCustomBarcode, ensureCustomBarcodeTables, createCustomBarcodes } = require('../custom-barcodes');
const { parseAttendanceCode } = require('../attendance-barcode');
const { getApiPermission } = require('../permissions');

function setup(day = '2026-12-17') {
  const db = new Database(':memory:');
  db.pragma('foreign_keys = ON');
  db.exec(`CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT, class_name TEXT)`);
  db.prepare('INSERT INTO students VALUES (?, ?, ?)').run('123456789', 'רחל כהן', 'ה1');
  db.prepare('INSERT INTO students VALUES (?, ?, ?)').run('987654321', 'לאה לוי', 'ו2');
  ensureCustomBarcodeTables(db);
  const clock = { day };
  return { db, clock, barcodes: createCustomBarcodes(db, { today: () => clock.day }) };
}

test('code is C + 6 digits, round-trips, and accepts the Hebrew-layout letter', () => {
  assert.equal(encodeCustomBarcode(12), 'C000012');
  assert.equal(parseCustomBarcode('C000012'), 12);
  assert.equal(parseCustomBarcode(' c000012 '), 12);
  assert.equal(parseCustomBarcode('ב000012'), 12);
  assert.equal(parseCustomBarcode('C000000'), null);
  assert.equal(parseCustomBarcode('C12'), null);
  assert.equal(parseCustomBarcode('STU-123'), null);
});

test('custom codes never look like lesson codes, and lesson codes never look like custom codes', () => {
  assert.equal(parseAttendanceCode(encodeCustomBarcode(12)), null);
  assert.equal(parseCustomBarcode('A00120501261217'), null);
});

test('the code is plain ASCII so Code 128 encodes it', async () => {
  const png = await bwipjs.toBuffer({ bcid: 'code128', text: encodeCustomBarcode(345), scale: 1, height: 10 });
  assert.ok(png.length > 0);
});

test('create, rename, deactivate and delete a barcode', () => {
  const { barcodes } = setup();
  assert.throws(() => barcodes.create({ name: '  ' }), /שם הברקוד חסר/);
  const created = barcodes.create({ name: 'כנס חנוכה', description: 'נוכחות בכנס' }, 1);
  assert.equal(created.code, encodeCustomBarcode(created.id));
  assert.equal(created.active, true);
  assert.equal(barcodes.update(created.id, { name: 'כנס חנוכה תשפ"ז' }).name, 'כנס חנוכה תשפ"ז');
  assert.equal(barcodes.update(created.id, { active: false }).active, false);
  assert.throws(() => barcodes.resolve(created.code), /הושבת/);
  assert.equal(barcodes.update(999, { name: 'x' }), null);
  assert.equal(barcodes.remove(created.id), true);
  assert.throws(() => barcodes.resolve(created.code), /לא נמצא/);
});

test('scanning a student records her once per day, and a new day records again', () => {
  const { barcodes, clock } = setup();
  const { id, code } = barcodes.create({ name: 'חלוקת ספרים' });
  assert.equal(barcodes.resolve(code).name, 'חלוקת ספרים');

  const first = barcodes.recordScan(id, 'STU-123456789', 1);
  assert.equal(first.name, 'רחל כהן');
  assert.equal(first.already, false);
  assert.equal(barcodes.recordScan(id, '123456789', 1).already, true);
  barcodes.recordScan(id, '987654321', 1);
  assert.throws(() => barcodes.recordScan(id, 'STU-000'), /תלמידה לא נמצאה/);

  clock.day = '2026-12-18';
  assert.equal(barcodes.recordScan(id, '123456789').already, false);

  const all = barcodes.listScans(id);
  assert.equal(all.scans.length, 3);
  assert.deepEqual(all.days, [{ date: '2026-12-18', count: 1 }, { date: '2026-12-17', count: 2 }]);
  const day = barcodes.listScans(id, '2026-12-17');
  assert.deepEqual(day.scans.map(s => s.name).sort(), ['לאה לוי', 'רחל כהן']);
  assert.equal(barcodes.list()[0].scan_count, 3);

  assert.equal(barcodes.removeScan(id, first.id), true);
  assert.equal(barcodes.listScans(id, '2026-12-17').scans.length, 1);
});

test('managing barcodes and recording scans follow the attendance permission', () => {
  assert.deepEqual(getApiPermission('/attendance/custom-barcodes', 'POST'), { feature: 'attendance', action: 'create' });
  assert.deepEqual(getApiPermission('/attendance/custom-barcodes/3', 'DELETE'), { feature: 'attendance', action: 'delete' });
  assert.deepEqual(getApiPermission('/attendance/custom-barcodes/3/scans', 'POST'), { feature: 'attendance', action: 'edit' });
  assert.deepEqual(getApiPermission('/attendance/custom-barcodes/3/scans/9', 'DELETE'), { feature: 'attendance', action: 'edit' });
  assert.deepEqual(getApiPermission('/attendance/custom-barcodes/resolve', 'GET'), { feature: 'attendance', action: 'view' });
});
