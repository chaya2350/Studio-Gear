import test from 'node:test';
import assert from 'node:assert/strict';
import { isAttendanceSessionBarcode, isCustomBarcode } from '../src/app/utils/attendance-barcode.ts';

test('recognizes compact and old lesson barcodes, not others', () => {
  assert.ok(isAttendanceSessionBarcode('A00120501261217'));
  assert.ok(isAttendanceSessionBarcode('ש00120501261217'));
  assert.ok(isAttendanceSessionBarcode(' ATT-T12-ה1-2026-12-17 '));
  assert.ok(!isAttendanceSessionBarcode('STU-123456789'));
  assert.ok(!isAttendanceSessionBarcode('A123'));
  assert.ok(!isAttendanceSessionBarcode('ORDER-5'));
});

test('recognizes custom barcodes from the admin screen, not lesson or student codes', () => {
  assert.ok(isCustomBarcode('C000012'));
  assert.ok(isCustomBarcode(' ב000012 '));
  assert.ok(!isCustomBarcode('C12'));
  assert.ok(!isCustomBarcode('A00120501261217'));
  assert.ok(!isCustomBarcode('STU-123456789'));
  assert.ok(!isAttendanceSessionBarcode('C000012'));
});
