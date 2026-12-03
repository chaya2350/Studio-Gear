const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const {
  parseStudentWorkbook, canonicalTrackValue, normalizeBirthDate, normalizeHebrewBirthDate,
  mergeStudentExtraFields
} = require('../student-import');

test('keeps הוראה distinct from הוראה מתקנת when normalizing imported track values', () => {
  assert.equal(canonicalTrackValue('הוראה'), 'הוראה');
  assert.equal(canonicalTrackValue('הוראה מתקנת'), 'הוראה מתקנת');
});

test('normalizes imported birth dates from ISO, Israeli, and Excel serial formats', () => {
  assert.equal(normalizeBirthDate('2001-02-03'), '2001-02-03');
  assert.equal(normalizeBirthDate('3/2/2001'), '2001-02-03');
  assert.equal(normalizeBirthDate('29.02.2000'), '2000-02-29');
  assert.equal(normalizeBirthDate('31/02/2001'), null);
  assert.equal(normalizeBirthDate(''), null);
});

test('normalizes Hebrew birthdays to recurring Hebrew day and month', () => {
  assert.equal(normalizeHebrewBirthDate('כ״ג שבט תשפ״ז'), '23-11');
  assert.equal(normalizeHebrewBirthDate('כ״ה חשוון תשפ״ז'), '25-8');
  assert.equal(normalizeHebrewBirthDate('ט״ו אדר ב׳ תשפ״ד'), '15-13');
  assert.equal(normalizeHebrewBirthDate('א׳ אדר תשפ״ה'), '1-14');
  assert.equal(normalizeHebrewBirthDate('31 שבט'), null);
});

test('parses imported Gregorian and Hebrew birth dates separately', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = {};
  setCell(sheet, 'A1', 'מספר זהות');
  setCell(sheet, 'B1', 'שם מלא');
  setCell(sheet, 'C1', 'ת. לידה לועזי');
  setCell(sheet, 'D1', 'ת. לידה עברי');
  setCell(sheet, 'A2', '123456789');
  setCell(sheet, 'B2', 'עדי כהן');
  setCell(sheet, 'C2', '3/2/2001');
  setCell(sheet, 'D2', 'כ״ג שבט תשס״א');
  sheet['!ref'] = 'A1:D2';

  XLSX.utils.book_append_sheet(workbook, sheet, 'תלמידות');
  const rows = parseStudentWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  assert.equal(rows[0].birth_date, '2001-02-03');
  assert.equal(rows[0].birth_date_hebrew, '23-11');
});

test('parses Gregorian birth dates from abbreviated headers', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = {};
  setCell(sheet, 'A1', 'ת.ז');
  setCell(sheet, 'B1', 'שם מלא');
  setCell(sheet, 'C1', 'ת.לידה');
  setCell(sheet, 'A2', '123456789');
  setCell(sheet, 'B2', 'תלמידה לדוגמה');
  setCell(sheet, 'C2', '14/9/2003');
  sheet['!ref'] = 'A1:C2';

  XLSX.utils.book_append_sheet(workbook, sheet, 'תלמידות');
  const rows = parseStudentWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  assert.equal(rows[0].birth_date, '2003-09-14');
});

test('imports government password for a student on the first-year Ruach sheet', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = {};
  setCell(sheet, 'A1', 'מספר זהות');
  setCell(sheet, 'B1', 'שם מלא');
  setCell(sheet, 'C1', 'מסלול');
  setCell(sheet, 'D1', 'שנה');
  setCell(sheet, 'E1', 'סיסמא לגוב');
  setCell(sheet, 'A2', '123456789');
  setCell(sheet, 'B2', 'תלמידה לדוגמה');
  setCell(sheet, 'C2', 'רוח');
  setCell(sheet, 'D2', 'א');
  setCell(sheet, 'E2', 0);
  sheet['!ref'] = 'A1:E2';

  XLSX.utils.book_append_sheet(workbook, sheet, 'רוח שנה א');
  const rows = parseStudentWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));

  assert.equal(rows.length, 1);
  assert.equal(rows[0].id_number, '123456789');
  assert.equal(rows[0].extra_fields['סיסמא לגוב'], '0');
  assert.equal(rows[0].track, 'רוח');
  assert.equal(rows[0].year, 'א');
});

test('reimported password replaces an older password header spelling', () => {
  const result = mergeStudentExtraFields(
    { 'סיסמה לגוב': 'old', 'פרט אחר': 'keep' },
    { 'סיסמא לגוב': 'new' }
  );

  assert.deepEqual(result, {
    merged: { 'פרט אחר': 'keep', 'סיסמא לגוב': 'new' },
    added: 0,
    passwordsImported: 1
  });
});

test('preserves different password fields when importing and reimporting', () => {
  const result = mergeStudentExtraFields(
    { 'סיסמת הדפסה': 'print-old', 'סיסמה לגוב': 'gov-old' },
    { 'סיסמא לגוב': 'gov-new', 'סיסמת הדפסה': 'print-new' }
  );
  assert.deepEqual(result, {
    merged: { 'סיסמא לגוב': 'gov-new', 'סיסמת הדפסה': 'print-new' },
    added: 0,
    passwordsImported: 2
  });
});

test('reimporting print passwords replaces spelling variants without changing other credentials', () => {
  const result = mergeStudentExtraFields(
    { 'סיסמת הדפסה': 'old', 'סיסמה לגוב': 'gov' },
    { 'סיסמה להדפסה': 'new' }
  );
  assert.deepEqual(result, {
    merged: { 'סיסמה לגוב': 'gov', 'סיסמה להדפסה': 'new' },
    added: 0,
    passwordsImported: 1
  });
});

test('print password variants replace each other in either direction and preserve unrelated passwords', () => {
  for (const [oldKey, newKey] of [
    ['סיסמת הדפסה', 'סיסמא להדפסה'],
    ['סיסמה להדפסה', 'סיסמת הדפסה'],
    ['סיסמא דהדפסה', 'סיסמה הדפסה']
  ]) {
    const result = mergeStudentExtraFields(
      { [oldKey]: 'old', 'סיסמה אישית': 'keep', 'סיסמת הדפסה שנה קודמת': 'archive' },
      { [newKey]: 'new' }
    );
    assert.deepEqual(result.merged, {
      'סיסמה אישית': 'keep',
      'סיסמת הדפסה שנה קודמת': 'archive',
      [newKey]: 'new'
    });
  }
});

test('imports print passwords from their own rows on first and second year sheets', () => {
  const workbook = XLSX.utils.book_new();
  for (const [sheetName, rows] of [
    ['שנה א', [
      ['111111111', 'תלמידה ראשונה', '00127'],
      ['222222222', 'תלמידה שנייה', '08019']
    ]],
    ['שנה ב', [
      ['333333333', 'תלמידה שלישית', '00533'],
      ['444444444', 'תלמידה רביעית', '00448']
    ]]
  ]) {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['מספר זהות', 'שם מלא', 'סיסמת הדפסה'],
      ...rows
    ]);
    XLSX.utils.book_append_sheet(workbook, sheet, sheetName);
  }
  const students = parseStudentWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  assert.deepEqual(students.map(student => [student.id_number, student.year, student.extra_fields['סיסמת הדפסה']]), [
    ['111111111', 'א', '00127'],
    ['222222222', 'א', '08019'],
    ['333333333', 'ב', '00533'],
    ['444444444', 'ב', '00448']
  ]);
});

test('imports distinct password columns from the same student row without mixing them', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.aoa_to_sheet([
    ['מספר', 'ת.ז.', 'משפחה', 'שם', 'שם משתמש', 'סיסמא', 'סיסמת הדפסה', 'שלוחה לטלפון', 'קוד לטלפון', 'סיסמא לאנגלית'],
    [1, '111111111', 'דוגמה', 'ראשונה', 'user-1', 'login-1', 'print-1', '101', '111111111', 'english-1'],
    [2, '222222222', 'דוגמה', 'שנייה', 'user-2', 'login-2', 'print-2', '102', '222222222', 'english-2']
  ]);
  XLSX.utils.book_append_sheet(workbook, sheet, 'שנה ב');
  const students = parseStudentWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  const secondStudent = students.find(student => student.id_number === '222222222');
  assert.ok(secondStudent);
  const { merged } = mergeStudentExtraFields(
    { 'סיסמא': 'old-login', 'סיסמת הדפסה': 'old-print' },
    secondStudent.extra_fields
  );
  assert.equal(merged['סיסמא'], 'login-2');
  assert.equal(merged['סיסמת הדפסה'], 'print-2');
  assert.equal(merged['סיסמא לאנגלית'], 'english-2');
});

function setCell(sheet, address, value) {
  sheet[address] = { t: typeof value === 'number' ? 'n' : 's', v: value };
}

test('parses student workbook and ignores numeric-only false positives as IDs', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = {};

  setCell(sheet, 'A1', 'מספר זהות');
  setCell(sheet, 'B1', 'שם פרטי');
  setCell(sheet, 'C1', 'שם משפחה');
  setCell(sheet, 'D1', 'מסלול');
  setCell(sheet, 'E1', 'כיתה');
  setCell(sheet, 'F1', 'מיקום מדף');
  setCell(sheet, 'A2', '123456789');
  setCell(sheet, 'B2', 'עדי');
  setCell(sheet, 'C2', 'כהן');
  setCell(sheet, 'D2', 'רוח');
  setCell(sheet, 'E2', 'יב');
  setCell(sheet, 'F2', '230');
  setCell(sheet, 'A3', '987654321');
  setCell(sheet, 'B3', 'רוני');
  setCell(sheet, 'C3', 'לוי');
  setCell(sheet, 'D3', 'תיאטרון');
  setCell(sheet, 'E3', 'יא');
  setCell(sheet, 'F3', '120');
  sheet['!ref'] = 'A1:F3';

  XLSX.utils.book_append_sheet(workbook, sheet, 'תלמידות');
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const rows = parseStudentWorkbook(buffer);

  assert.equal(rows.length, 2);
  assert.equal(rows[0].id_number, '123456789');
  assert.equal(rows[0].name, 'כהן עדי'); // שם משפחה קודם
  assert.equal(rows[0].extra_fields['שם פרטי'], 'עדי');
  assert.equal(rows[0].extra_fields['שם משפחה'], 'כהן');
  assert.equal(rows[0].track, 'רוח');
  assert.equal(rows[0].year, 'יב');
  assert.equal(rows[0].extra_fields['מיקום מדף'], '230');
  assert.equal(rows[1].id_number, '987654321');
  assert.equal(rows[1].name, 'לוי רוני');
  assert.equal(rows[1].track, 'תיאטרון');
  assert.equal(rows[1].year, 'יא');
  assert.equal(rows[1].extra_fields['מיקום מדף'], '120');
});

test('normalizes Hebrew aliases for track and phone-code fields', () => {
  const workbook = XLSX.utils.book_new();
  const sheet = {};

  setCell(sheet, 'A1', 'מספר זהות');
  setCell(sheet, 'B1', 'שם מלא');
  setCell(sheet, 'C1', 'קוד לטלפון');
  setCell(sheet, 'D1', 'מסלול');
  setCell(sheet, 'E1', 'כיתה');
  setCell(sheet, 'A2', '555666777');
  setCell(sheet, 'B2', 'נועה לוי');
  setCell(sheet, 'C2', '02');
  setCell(sheet, 'D2', 'ורו"ח');
  setCell(sheet, 'E2', 'י"ב');
  sheet['!ref'] = 'A1:E2';

  XLSX.utils.book_append_sheet(workbook, sheet, 'תלמידות');
  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const rows = parseStudentWorkbook(buffer);

  assert.equal(rows[0].phone_code, '02');
  assert.equal(rows[0].track, 'רוח');
  assert.equal(rows[0].year, 'יב');
});

test('normalizes electrical engineering track alias to energy engineering', () => {
  assert.equal(canonicalTrackValue('הנדסת חשמל'), 'הנדסת אנרגיה');
});

test('converts specialization year values to the real workbook year names: שנה א תשפז and שנה ב תשפז', () => {
  const workbook = XLSX.utils.book_new();

  const sheetA = {};
  setCell(sheetA, 'A1', 'מספר זהות');
  setCell(sheetA, 'B1', 'שם מלא');
  setCell(sheetA, 'C1', 'כיתה');
  setCell(sheetA, 'A2', '111');
  setCell(sheetA, 'B2', 'אילה כהן');
  setCell(sheetA, 'C2', 'התמחות');
  sheetA['!ref'] = 'A1:C2';
  XLSX.utils.book_append_sheet(workbook, sheetA, 'שנה א תשפז');

  const sheetB = {};
  setCell(sheetB, 'A1', 'מספר זהות');
  setCell(sheetB, 'B1', 'שם מלא');
  setCell(sheetB, 'C1', 'כיתה');
  setCell(sheetB, 'A2', '222');
  setCell(sheetB, 'B2', 'בנה כהן');
  setCell(sheetB, 'C2', 'התמחות');
  sheetB['!ref'] = 'A1:C2';
  XLSX.utils.book_append_sheet(workbook, sheetB, 'שנה ב תשפז');

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const rows = parseStudentWorkbook(buffer);

  assert.equal(rows[0].year, 'א');
  assert.equal(rows[1].year, 'ב');
});

test('imports birth dates from the second workbook sheet and resolves its year from the sheet name', () => {
  const workbook = XLSX.utils.book_new();
  const sheetA = {};
  setCell(sheetA, 'A1', 'מספר זהות');
  setCell(sheetA, 'B1', 'שם מלא');
  setCell(sheetA, 'C1', 'ת. לידה לועזי');
  setCell(sheetA, 'D1', 'ת. לידה עברי');
  setCell(sheetA, 'E1', 'כיתה');
  setCell(sheetA, 'A2', '111');
  setCell(sheetA, 'B2', 'אילה כהן');
  setCell(sheetA, 'C2', '3/2/2001');
  setCell(sheetA, 'D2', 'כ״ג שבט תשס״א');
  setCell(sheetA, 'E2', 'התמחות');
  sheetA['!ref'] = 'A1:E2';
  XLSX.utils.book_append_sheet(workbook, sheetA, 'שנה א תשפז');

  const sheetB = {};
  setCell(sheetB, 'A1', 'מספר זהות');
  setCell(sheetB, 'B1', 'שם מלא');
  setCell(sheetB, 'C1', 'ת. לידה לועזי');
  setCell(sheetB, 'D1', 'ת. לידה עברי');
  setCell(sheetB, 'E1', 'כיתה');
  setCell(sheetB, 'A2', '222');
  setCell(sheetB, 'B2', 'בנה כהן');
  setCell(sheetB, 'C2', '4/5/2002');
  setCell(sheetB, 'D2', 'ט״ו אדר ב׳ תשס״ב');
  setCell(sheetB, 'E2', 'התמחות');
  sheetB['!ref'] = 'A1:E2';
  XLSX.utils.book_append_sheet(workbook, sheetB, 'שנה ב תשפז');

  const rows = parseStudentWorkbook(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
  const yearB = rows.find((row) => row.id_number === '222');

  assert.ok(yearB);
  assert.equal(yearB.year, 'ב');
  assert.equal(yearB.birth_date, '2002-05-04');
  assert.equal(yearB.birth_date_hebrew, '15-13');
});
