import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  studentFamilyName, studentGivenNames, displayStudentName, compareByFamilyName, compareByGivenName,
} from '../src/app/utils/student-name.ts';

// [שם שמור, שדות נוספים, משפחה צפויה, פרטי צפוי]
const cases = [
  // ── אחרי הסידור: משפחה קודם, עם שדות מהייבוא ──
  ['כהן רחל',              { 'שם פרטי': 'רחל', 'שם משפחה': 'כהן' },               'כהן',    'רחל'],
  ['כהן רחל לאה',          { 'שם פרטי': 'רחל לאה', 'שם משפחה': 'כהן' },           'כהן',    'רחל לאה'],
  ['לוי לאה בת שבע',       { 'שם פרטי': 'לאה בת שבע', 'שם משפחה': 'לוי' },        'לוי',    'לאה בת שבע'],
  ['בן דוד רחל לאה',       { 'שם פרטי': 'רחל לאה', 'שם משפחה': 'בן דוד' },        'בן דוד', 'רחל לאה'],
  ['בן דוד רחל',           { 'שם משפחה': 'בן דוד' },                               'בן דוד', 'רחל'],
  // ── נוספה ידנית לפני היום: יש רק "שם פרטי" ──
  ['כהן רחל לאה',          { 'שם פרטי': 'רחל לאה' },                               'כהן',    'רחל לאה'],
  ['בן דוד רחל לאה',       { 'שם פרטי': 'רחל לאה' },                               'בן דוד', 'רחל לאה'],
  // שם שנשאר בסדר הישן (לא היה אפשר לסדר) אבל יש שם פרטי — עדיין מפורק נכון
  ['רחל לאה בן דוד',       { 'שם פרטי': 'רחל לאה' },                               'בן דוד', 'רחל לאה'],
  // ── בלי שום שדה עזר: המילה הראשונה היא שם המשפחה ──
  ['כהן רחל לאה',          {},                                                     'כהן',    'רחל לאה'],
  ['כהן רחל',              undefined,                                              'כהן',    'רחל'],
  ['כהן',                  {},                                                     'כהן',    ''],
  // רווחים כפולים
  ['  כהן   רחל  לאה ',    { 'שם משפחה': ' כהן ' },                                'כהן',    'רחל לאה'],
];

test('family and given names are split correctly (single, double and triple given names)', () => {
  for (const [name, extra, family, given] of cases) {
    assert.equal(studentFamilyName(name, extra), family, `family of "${name}"`);
    assert.equal(studentGivenNames(name, extra), given, `given of "${name}"`);
  }
});

test('display: family first by default, given first when sorting by first name', () => {
  assert.equal(displayStudentName('כהן רחל לאה', { 'שם משפחה': 'כהן' }), 'כהן רחל לאה');
  assert.equal(displayStudentName('כהן רחל לאה', { 'שם משפחה': 'כהן' }, 'name'), 'רחל לאה כהן');
  assert.equal(displayStudentName('בן דוד רחל לאה', { 'שם פרטי': 'רחל לאה' }), 'בן דוד רחל לאה');
  assert.equal(displayStudentName('בן דוד רחל לאה', { 'שם פרטי': 'רחל לאה' }, 'name'), 'רחל לאה בן דוד');
  // an old-order leftover is still shown family-first
  assert.equal(displayStudentName('רחל לאה בן דוד', { 'שם פרטי': 'רחל לאה' }), 'בן דוד רחל לאה');
  // no extra fields, two given names
  assert.equal(displayStudentName('כהן רחל לאה', {}), 'כהן רחל לאה');
  assert.equal(displayStudentName('כהן רחל לאה', {}, 'name'), 'רחל לאה כהן');
  // single word stays as is
  assert.equal(displayStudentName('כהן', {}), 'כהן');
});

test('sorting by family name, then by given names', () => {
  const s = (name, extra = {}) => ({ name, extra_data: extra });
  const list = [
    s('לוי שרה'),
    s('כהן רחל לאה', { 'שם משפחה': 'כהן' }),
    s('בן דוד חיה', { 'שם משפחה': 'בן דוד' }),
    s('כהן רחל', { 'שם משפחה': 'כהן' }),
    s('כהן אסתר מלכה', { 'שם פרטי': 'אסתר מלכה' }),
  ];
  assert.deepEqual([...list].sort(compareByFamilyName).map(x => x.name),
    ['בן דוד חיה', 'כהן אסתר מלכה', 'כהן רחל', 'כהן רחל לאה', 'לוי שרה']);
  assert.deepEqual([...list].sort(compareByGivenName).map(x => x.name),
    ['כהן אסתר מלכה', 'בן דוד חיה', 'כהן רחל', 'כהן רחל לאה', 'לוי שרה']);
});
