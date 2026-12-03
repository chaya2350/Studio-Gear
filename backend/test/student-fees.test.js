'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { initializeStudentFees, createStudentFees, toAgorot } = require('../student-fees');
const { initializePermissionSchema, getApiPermission } = require('../permissions');

function setup() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE students (id INTEGER PRIMARY KEY, id_number TEXT, name TEXT, phone TEXT, track TEXT, year TEXT);
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
    INSERT INTO users VALUES (1, 'מזכירה');
    INSERT INTO students VALUES
      (1, '111', 'כהן שרה', '050', 'אדריכלות', 'א'),
      (2, '222', 'לוי רבקה', '', 'אדריכלות', 'א'),
      (3, '333', 'מזרחי רחל', '', 'אדריכלות', 'ב'),
      (4, '444', 'פרץ לאה', '', 'גרפיקה', 'א'),
      (5, '555', 'אברהם מרים', '', 'אדריכלות / גרפיקה', 'א');
  `);
  initializeStudentFees(db);
  return { db, fees: createStudentFees(db, { now: () => new Date('2026-12-03T10:00:00Z') }) };
}

test('toAgorot handles strings, commas and rounding', () => {
  assert.equal(toAgorot('1,250.50'), 125050);
  assert.equal(toAgorot(19.999), 2000);
  assert.ok(Number.isNaN(toAgorot('abc')));
});

test('groups list every track+year combo, including multi-track students', () => {
  const { fees } = setup();
  assert.deepEqual(fees.listGroups(), [
    { track: 'אדריכלות', year: 'א', count: 3 },
    { track: 'אדריכלות', year: 'ב', count: 1 },
    { track: 'גרפיקה', year: 'א', count: 2 },
  ]);
});

test('resolve: track+year, whole track, exclude and manual include', () => {
  const { fees } = setup();
  const names = opts => fees.resolveStudents(opts).map(s => s.id).sort();
  assert.deepEqual(names({ targets: [{ track: 'אדריכלות', year: 'א' }] }), [1, 2, 5]);
  assert.deepEqual(names({ targets: [{ track: 'אדריכלות', year: '' }] }), [1, 2, 3, 5]);
  assert.deepEqual(names({ targets: [{ track: 'אדריכלות', year: 'א' }], excludeStudentIds: [2], includeStudentIds: [4] }), [1, 4, 5]);
  assert.deepEqual(names({ targets: [{ track: 'אדריכלות', year: 'א' }, { track: 'גרפיקה', year: 'א' }] }), [1, 2, 4, 5], 'no duplicates');
  assert.deepEqual(names({ includeStudentIds: [3] }), [3]);
});

test('create fee: validation and charges per student', () => {
  const { db, fees } = setup();
  assert.throws(() => fees.createFee({ title: '', amount: 100, targets: [{ track: 'גרפיקה' }] }), /שם/);
  assert.throws(() => fees.createFee({ title: 'פרקטיקום', amount: 0, targets: [{ track: 'גרפיקה' }] }), /סכום/);
  assert.throws(() => fees.createFee({ title: 'פרקטיקום', amount: 100, targets: [{ track: 'אין כזה' }] }), /לא נבחרו/);
  const { id, studentCount } = fees.createFee({ title: ' פרקטיקום ', amount: '350', targets: [{ track: 'גרפיקה', year: 'א' }], userId: 1 });
  assert.equal(studentCount, 2);
  assert.equal(db.prepare('SELECT title FROM fees WHERE id=?').get(id).title, 'פרקטיקום');
  const list = fees.listFees();
  assert.deepEqual(list[0], { id, title: 'פרקטיקום', description: null, created_at: '2026-12-03T10:00:00.000Z', amount: 350, student_count: 2, paid_count: 0, expected: 700, collected: 0, outstanding: 700 });
});

test('partial payments, balance, status and overpay protection', () => {
  const { fees } = setup();
  const { id } = fees.createFee({ title: 'פרקטיקום', amount: 300, targets: [{ track: 'גרפיקה', year: 'א' }] });
  const leah = fees.getFee(id).students.find(s => s.student_id === 4);
  assert.equal(leah.status, 'unpaid');

  assert.equal(fees.recordPayment(leah.charge_id, { amount: 100, method: 'cash', paid_at: '2026-12-01', userId: 1 }).balance, 200);
  assert.throws(() => fees.recordPayment(leah.charge_id, { amount: 250, method: 'cash' }), /גבוה מהיתרה \(200 ₪\)/);
  assert.throws(() => fees.recordPayment(leah.charge_id, { amount: 50, method: 'bitcoin' }), /אמצעי/);
  assert.throws(() => fees.recordPayment(leah.charge_id, { amount: 50, method: 'cash', paid_at: '2026-12-31' }), /בעתיד/);
  assert.throws(() => fees.recordPayment(leah.charge_id, { amount: 50, method: 'cash', paid_at: '2026-02-30' }), /תאריך/);

  let row = fees.getFee(id).students.find(s => s.student_id === 4);
  assert.deepEqual([row.paid, row.balance, row.status], [100, 200, 'partial']);
  assert.equal(row.payments[0].method_label, 'מזומן');
  assert.equal(row.payments[0].recorded_by, 'מזכירה');

  fees.recordPayment(leah.charge_id, { amount: 200, method: 'transfer' });
  row = fees.getFee(id).students.find(s => s.student_id === 4);
  assert.deepEqual([row.paid, row.balance, row.status], [300, 0, 'paid']);
  assert.throws(() => fees.recordPayment(leah.charge_id, { amount: 1, method: 'cash' }), /במלואו/);

  const summary = fees.listFees()[0];
  assert.deepEqual([summary.paid_count, summary.collected, summary.outstanding], [1, 300, 300]);
  assert.deepEqual(fees.studentFees(4).map(f => [f.title, f.status, f.balance]), [['פרקטיקום', 'paid', 0]]);

  fees.deletePayment(row.payments[1].id);
  assert.equal(fees.getFee(id).students.find(s => s.student_id === 4).status, 'partial');
});

test('add/remove students; removal and deletion blocked once paid', () => {
  const { fees } = setup();
  const { id } = fees.createFee({ title: 'סיור', amount: 50, targets: [{ track: 'גרפיקה', year: 'א' }] });
  assert.deepEqual(fees.addStudents(id, [1, 4, 999]), { added: 1 }, 'existing and unknown ignored');
  fees.removeStudent(id, 1);
  assert.equal(fees.getFee(id).students.length, 2);

  const charge = fees.getFee(id).students[0];
  fees.recordPayment(charge.charge_id, { amount: 20, method: 'cash' });
  assert.throws(() => fees.removeStudent(id, charge.student_id), /כבר נרשם תשלום/);
  assert.throws(() => fees.deleteFee(id), /כבר נרשמו/);
});

test('changing the amount updates all students but not below what was paid', () => {
  const { fees } = setup();
  const { id } = fees.createFee({ title: 'חומרים', amount: 100, targets: [{ track: 'אדריכלות', year: 'ב' }] });
  const charge = fees.getFee(id).students[0];
  fees.recordPayment(charge.charge_id, { amount: 80, method: 'check' });
  assert.throws(() => fees.updateFee(id, { amount: 50 }), /80/);
  fees.updateFee(id, { amount: 120, title: 'חומרים לפרויקט' });
  const fee = fees.getFee(id);
  assert.deepEqual([fee.title, fee.amount, fee.students[0].balance], ['חומרים לפרויקט', 120, 40]);
});

test('delete fee without payments removes its charges', () => {
  const { db, fees } = setup();
  const { id } = fees.createFee({ title: 'זמני', amount: 10, targets: [{ track: 'אדריכלות' }] });
  fees.deleteFee(id);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM fee_charges').get().n, 0);
  assert.throws(() => fees.getFee(id), /לא נמצא/);
});

test('permissions: /fees maps to fees; new feature defaults to admin+secretary only', () => {
  assert.deepEqual(getApiPermission('/fees/charges/3/payments', 'POST'), { feature: 'fees', action: 'create' });
  assert.deepEqual(getApiPermission('/fees/payments/3', 'DELETE'), { feature: 'fees', action: 'delete' });
  const db = new Database(':memory:');
  initializePermissionSchema(db);
  const enabled = role => db.prepare("SELECT enabled FROM role_permissions WHERE role_key=? AND permission_key='fees' AND action='view'").get(role).enabled;
  assert.equal(enabled('secretary'), 1);
  assert.equal(enabled('laborant'), 0);
  assert.equal(db.prepare("SELECT enabled FROM role_permissions WHERE role_key='laborant' AND permission_key='loans' AND action='view'").get().enabled, 1);
  db.prepare("UPDATE role_permissions SET enabled=1 WHERE role_key='laborant' AND permission_key='fees'").run();
  initializePermissionSchema(db);
  assert.equal(enabled('laborant'), 1, 'admin change survives restart');
});

test('payment "today" uses Israel date (after midnight Israel, before midnight UTC)', () => {
  const { db } = setup();
  // 2026-12-03 01:30 בישראל = 2026-12-02 23:30 UTC
  const fees = createStudentFees(db, { now: () => new Date('2026-12-02T23:30:00Z') });
  const { id } = fees.createFee({ title: 'x', amount: 10, targets: [{ track: 'גרפיקה' }] });
  const charge = fees.getFee(id).students[0];
  fees.recordPayment(charge.charge_id, { amount: 5, method: 'cash', paid_at: '2026-12-03' });
  fees.recordPayment(charge.charge_id, { amount: 5, method: 'cash' });
  assert.deepEqual(fees.getFee(id).students[0].payments.map(p => p.paid_at), ['2026-12-03', '2026-12-03']);
});
