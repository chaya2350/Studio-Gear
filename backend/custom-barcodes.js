// ברקודים מותאמים: מטרות נוספות שהסמינר מגדיר במסך הניהול (למשל: כנס, חלוקת ספרים, יציאה מוקדמת).
//
// לכל ברקוד שם ותיאור. מדפיסים אותו, סורקים אותו במסך "רישום נוכחות" (או בכל מקום במערכת עם סורק),
// ואחריו סורקים ברקודי תלמידות (STU-…). כל סריקה נרשמת לתלמידה עם התאריך, פעם אחת ביום לכל ברקוד.
//
// פורמט הברקוד: C + 6 ספרות (מזהה הברקוד), למשל C000012 — אותו עיקרון כמו ברקוד השיעור (A + ספרות):
// תווי ASCII בלבד, קצר, ונסרק היטב בקוד 128. "ב" במקום C — מה שסורק במקלדת בפריסה עברית מקליד.

const CODE_RE = /^[Ccב](\d{6})$/;
const MAX_NAME = 60;
const MAX_DESCRIPTION = 300;

function encodeCustomBarcode(id) {
  const number = Number(id);
  if (!Number.isInteger(number) || number < 1 || number > 999999) throw new Error('מזהה ברקוד לא תקין');
  return `C${String(number).padStart(6, '0')}`;
}

/** מחזיר את מזהה הברקוד המותאם, או null אם זה לא ברקוד מותאם. */
function parseCustomBarcode(rawBarcode) {
  const match = CODE_RE.exec(String(rawBarcode || '').trim());
  if (!match) return null;
  const id = Number(match[1]);
  return id >= 1 ? id : null;
}

function ensureCustomBarcodeTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS custom_barcodes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      description TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS custom_barcode_scans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      barcode_id INTEGER NOT NULL REFERENCES custom_barcodes(id) ON DELETE CASCADE,
      id_number TEXT NOT NULL REFERENCES students(id_number) ON DELETE CASCADE,
      scan_date TEXT NOT NULL,
      scanned_by INTEGER,
      scanned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (barcode_id, id_number, scan_date)
    );
    CREATE INDEX IF NOT EXISTS custom_barcode_scans_barcode_idx ON custom_barcode_scans(barcode_id, scan_date);
  `);
}

function cleanText(value, max, field, { required = false } = {}) {
  const text = String(value ?? '').trim();
  if (required && !text) throw new Error(`${field} חסר`);
  if (text.length > max) throw new Error(`${field} ארוך מדי (עד ${max} תווים)`);
  return text || null;
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function createCustomBarcodes(db, { today }) {
  const withCode = row => row && { ...row, active: Boolean(row.active), code: encodeCustomBarcode(row.id) };

  function get(id) {
    return withCode(db.prepare(`
      SELECT b.*, (SELECT COUNT(*) FROM custom_barcode_scans s WHERE s.barcode_id = b.id) AS scan_count
      FROM custom_barcodes b WHERE b.id = ?
    `).get(id));
  }

  function list() {
    return db.prepare(`
      SELECT b.*, (SELECT COUNT(*) FROM custom_barcode_scans s WHERE s.barcode_id = b.id) AS scan_count
      FROM custom_barcodes b ORDER BY b.active DESC, b.name COLLATE NOCASE
    `).all().map(withCode);
  }

  function create(input, userId) {
    const name = cleanText(input?.name, MAX_NAME, 'שם הברקוד', { required: true });
    const description = cleanText(input?.description, MAX_DESCRIPTION, 'התיאור');
    const result = db.prepare('INSERT INTO custom_barcodes (name, description, created_by) VALUES (?, ?, ?)')
      .run(name, description, userId ?? null);
    return get(result.lastInsertRowid);
  }

  function update(id, input) {
    const current = get(id);
    if (!current) return null;
    const name = input?.name === undefined ? current.name : cleanText(input.name, MAX_NAME, 'שם הברקוד', { required: true });
    const description = input?.description === undefined ? current.description : cleanText(input.description, MAX_DESCRIPTION, 'התיאור');
    const active = input?.active === undefined ? current.active : Boolean(input.active);
    db.prepare('UPDATE custom_barcodes SET name = ?, description = ?, active = ? WHERE id = ?')
      .run(name, description, active ? 1 : 0, id);
    return get(id);
  }

  function remove(id) {
    return db.prepare('DELETE FROM custom_barcodes WHERE id = ?').run(id).changes > 0;
  }

  /** ברקוד שנסרק → הברקוד המותאם הפעיל, או שגיאה בעברית. */
  function resolve(rawBarcode) {
    const id = parseCustomBarcode(rawBarcode);
    if (!id) throw Object.assign(new Error('זה לא ברקוד מותאם'), { status: 400 });
    const barcode = get(id);
    if (!barcode) throw Object.assign(new Error('הברקוד לא נמצא. ייתכן שנמחק במסך הניהול'), { status: 404 });
    if (!barcode.active) throw Object.assign(new Error(`הברקוד "${barcode.name}" הושבת במסך הניהול`), { status: 409 });
    return barcode;
  }

  function recordScan(barcodeId, rawStudent, userId) {
    const barcode = get(barcodeId);
    if (!barcode) throw Object.assign(new Error('הברקוד לא נמצא'), { status: 404 });
    if (!barcode.active) throw Object.assign(new Error(`הברקוד "${barcode.name}" הושבת במסך הניהול`), { status: 409 });
    const idNumber = String(rawStudent || '').trim().replace(/^STU-/i, '');
    if (!idNumber) throw Object.assign(new Error('מספר זהות חסר'), { status: 400 });
    const student = db.prepare('SELECT id_number, name FROM students WHERE id_number = ?').get(idNumber);
    if (!student) throw Object.assign(new Error('תלמידה לא נמצאה'), { status: 404 });
    const date = today();
    const result = db.prepare(`
      INSERT INTO custom_barcode_scans (barcode_id, id_number, scan_date, scanned_by) VALUES (?, ?, ?, ?)
      ON CONFLICT (barcode_id, id_number, scan_date) DO NOTHING
    `).run(barcode.id, student.id_number, date, userId ?? null);
    const scan = db.prepare('SELECT * FROM custom_barcode_scans WHERE barcode_id = ? AND id_number = ? AND scan_date = ?')
      .get(barcode.id, student.id_number, date);
    return { ...scan, name: student.name, already: result.changes === 0 };
  }

  function removeScan(barcodeId, scanId) {
    return db.prepare('DELETE FROM custom_barcode_scans WHERE id = ? AND barcode_id = ?').run(scanId, barcodeId).changes > 0;
  }

  /** הסריקות של ברקוד: לתאריך מסוים, או כולן. כולל סיכום לפי תאריכים. */
  function listScans(barcodeId, date) {
    const barcode = get(barcodeId);
    if (!barcode) return null;
    const filterDate = isIsoDate(date) ? date : null;
    const scans = db.prepare(`
      SELECT s.id, s.id_number, s.scan_date, s.scanned_at, st.name, st.class_name
      FROM custom_barcode_scans s JOIN students st ON st.id_number = s.id_number
      WHERE s.barcode_id = ? ${filterDate ? 'AND s.scan_date = ?' : ''}
      ORDER BY s.scan_date DESC, s.scanned_at DESC
    `).all(...(filterDate ? [barcodeId, filterDate] : [barcodeId]));
    const days = db.prepare(`
      SELECT scan_date AS date, COUNT(*) AS count FROM custom_barcode_scans
      WHERE barcode_id = ? GROUP BY scan_date ORDER BY scan_date DESC
    `).all(barcodeId);
    return { barcode, date: filterDate, scans, days };
  }

  return { list, get, create, update, remove, resolve, recordScan, removeScan, listScans };
}

module.exports = { encodeCustomBarcode, parseCustomBarcode, ensureCustomBarcodeTables, createCustomBarcodes };
