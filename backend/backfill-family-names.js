// משלים לכל תלמידה את השדות "שם משפחה" ו"שם פרטי" מתוך קובץ הייבוא של המזכירות.
// אחרי ההשלמה, מנגנון student-name-order.js שרץ בהפעלת השרת מסדר את השמות
// ל"משפחה פרטי" (עם גיבוי אוטומטי משלו). הסקריפט לא משנה את השם עצמו.
//
// שימוש (ברירת מחדל: הצגה בלבד, בלי שינוי במסד):
//   node backfill-family-names.js "C:\path\to\file.xlsx"
// החלה בפועל (אחרי גיבוי אוטומטי של המסד):
//   node backfill-family-names.js "C:\path\to\file.xlsx" --apply

const fs = require('fs');
const path = require('path');

function clean(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

function parseExtra(extraData) {
  try {
    const parsed = JSON.parse(extraData || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * ממיר שורות מהייבוא (מערך של מערכים, שורה ראשונה = כותרות) למפה: ת.ז. -> {family, given}.
 * מזהה עמודות לפי שם: ת.ז. (כל כותרת שמכילה "זהות"), "משפחה", "שם פרטי".
 */
function readImportRows(sheetsRows) {
  const map = new Map();
  for (const rows of sheetsRows) {
    if (!rows.length) continue;
    const headers = rows[0].map(h => clean(h));
    const idCol = headers.findIndex(h => h.includes('זהות'));
    const familyCol = headers.indexOf('משפחה');
    const givenCol = headers.indexOf('שם פרטי');
    if (idCol < 0 || familyCol < 0 || givenCol < 0) continue;
    for (const row of rows.slice(1)) {
      const id = String(row[idCol] ?? '').replace(/\D/g, '');
      const family = clean(row[familyCol]);
      const given = clean(row[givenCol]);
      if (!id || !family || !given || map.has(id)) continue;
      map.set(id, { family, given });
    }
  }
  return map;
}

/**
 * מחשב מה ישתנה. לא משנה כלום.
 * בטיחות: משלימים רק אם השם השמור מתחיל בשם הפרטי או מסתיים בשם המשפחה מהקובץ,
 * כלומר הקובץ והמסד מתארים את אותה תלמידה. שאר המקרים נרשמים כחריגים.
 */
function buildPlan(students, importMap) {
  const updates = [];
  const skipped = [];
  for (const student of students) {
    const id = String(student.id_number ?? '').replace(/\D/g, '');
    const imp = importMap.get(id);
    if (!imp) {
      skipped.push({ id_number: student.id_number, reason: 'לא נמצאה בקובץ' });
      continue;
    }
    const extra = parseExtra(student.extra_data);
    const name = clean(student.name);
    const looksRight = name.startsWith(`${imp.given} `) || name.endsWith(` ${imp.family}`) || name.includes(imp.family);
    if (!looksRight) {
      skipped.push({ id_number: student.id_number, reason: `השם "${name}" לא תואם לקובץ`, name });
      continue;
    }
    const next = { ...extra };
    let touched = false;
    if (!clean(next['שם משפחה'])) { next['שם משפחה'] = imp.family; touched = true; }
    if (!clean(next['שם פרטי'])) { next['שם פרטי'] = imp.given; touched = true; }
    if (touched) updates.push({ id: student.id, id_number: student.id_number, extra_data: JSON.stringify(next) });
  }
  return { updates, skipped };
}

function main() {
  const [, , file, flag] = process.argv;
  if (!file) {
    console.error('שימוש: node backfill-family-names.js <קובץ.xlsx> [--apply]');
    process.exit(1);
  }
  const apply = flag === '--apply';
  const dataDir = process.env.STUDIO_DATA_DIR || __dirname;
  const dbFile = path.join(dataDir, 'studio.db');
  const XLSX = require('xlsx');
  const Database = require('better-sqlite3');

  const wb = XLSX.readFile(file);
  const sheets = wb.SheetNames.map(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: '' }));
  const importMap = readImportRows(sheets);
  const db = new Database(dbFile, { readonly: !apply });
  const students = db.prepare('SELECT id, id_number, name, extra_data FROM students').all();
  const { updates, skipped } = buildPlan(students, importMap);

  console.log(`תלמידות במסד: ${students.length} | בקובץ: ${importMap.size}`);
  console.log(`להשלמה: ${updates.length} | לא שונו: ${skipped.length}`);
  for (const s of skipped.slice(0, 20)) console.log(`  - ${s.id_number}: ${s.reason}`);

  if (!apply) {
    console.log('\nזו הצגה בלבד. להחלה הריצי שוב עם --apply');
    db.close();
    return;
  }
  db.close();

  const backupsDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupsDir, `before-backfill-family-names-${stamp}.db`);
  const writable = new Database(dbFile);
  writable.prepare('VACUUM INTO ?').run(backupFile);
  const upd = writable.prepare('UPDATE students SET extra_data = ? WHERE id = ?');
  writable.transaction(() => {
    for (const u of updates) upd.run(u.extra_data, u.id);
  })();
  writable.close();
  console.log(`עודכנו ${updates.length} תלמידות. גיבוי: ${backupFile}`);
  console.log('הפעילי מחדש את השרת כדי שהמנגנון יסדר את השמות ל"משפחה פרטי".');
}

if (require.main === module) main();

module.exports = { readImportRows, buildPlan };
