import test from 'node:test';
import assert from 'node:assert/strict';
import type { FeeStudentRow } from '../src/app/utils/fees.ts';
import {
  feeExportFileNameParts, filterFeeRows, formatShekels, summarizeRows, targetLabel, validatePaymentAmount,
} from '../src/app/utils/fees.ts';
import { buildExportFileName } from '../src/app/utils/export-file-name.ts';
import { nameMatches } from '../src/app/utils/name-search.ts';

function row(id: number, name: string, amount: number, paid: number): FeeStudentRow {
  const balance = Math.max(0, amount - paid);
  return {
    charge_id: id, student_id: id, name, id_number: `00${id}`, track: 'אדריכלות', year: 'א', phone: '',
    amount, paid, balance, status: paid >= amount ? 'paid' : paid > 0 ? 'partial' : 'unpaid', payments: [],
  };
}

const rows = [row(1, 'כהן שרה', 300, 300), row(2, 'לוי רבקה', 300, 100), row(3, 'מזרחי רחל', 300, 0)];

test('status filters, "open" = not fully paid', () => {
  const ids = (status: Parameters<typeof filterFeeRows>[1], q = '') => filterFeeRows(rows, status, q, nameMatches).map(r => r.student_id);
  assert.deepEqual(ids('all'), [1, 2, 3]);
  assert.deepEqual(ids('open'), [2, 3]);
  assert.deepEqual(ids('partial'), [2]);
  assert.deepEqual(ids('paid'), [1]);
  assert.deepEqual(ids('all', 'רבקה לוי'), [2], 'name words in any order');
  assert.deepEqual(ids('all', '003'), [3], 'by id number');
});

test('summary totals', () => {
  assert.deepEqual(summarizeRows(rows), { count: 3, paidCount: 1, expected: 900, collected: 400, outstanding: 500 });
  assert.deepEqual(summarizeRows([]), { count: 0, paidCount: 0, expected: 0, collected: 0, outstanding: 0 });
});

test('export file name follows the filter', () => {
  const name = (status: Parameters<typeof feeExportFileNameParts>[1], q = '') => buildExportFileName(feeExportFileNameParts('פרקטיקום תשפ"ז', status, q), 'xlsx', 'תשלום');
  assert.equal(name('all'), 'תשלום פרקטיקום תשפ״ז.xlsx');
  assert.equal(name('open'), 'תשלום פרקטיקום תשפ״ז - עדיין חייבות.xlsx');
  assert.equal(name('paid', 'כהן'), 'תשלום פרקטיקום תשפ״ז - שילמו - חיפוש כהן.xlsx');
});

test('payment amount validation', () => {
  assert.equal(validatePaymentAmount('100', 200), null);
  assert.equal(validatePaymentAmount(200, 200), null);
  assert.equal(validatePaymentAmount('0', 200), 'נא להזין סכום חיובי');
  assert.equal(validatePaymentAmount('abc', 200), 'נא להזין סכום חיובי');
  assert.match(validatePaymentAmount('200.01', 200)!, /גבוה מהיתרה/);
});

test('labels', () => {
  assert.equal(formatShekels(1250.5), '1,250.5 ₪');
  assert.equal(targetLabel({ track: 'גרפיקה', year: 'ב' }), 'גרפיקה ב');
  assert.equal(targetLabel({ track: 'גרפיקה', year: '' }), 'גרפיקה (כל השנים)');
});
