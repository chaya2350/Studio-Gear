// שמות תלמידות נשמרים בסדר "שם משפחה ושם פרטי" (כהן רחל),
// כך שכל הרשימות, המיונים והחיפושים במערכת מציגים קודם את שם המשפחה.

function cleanSpaces(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

function parseExtra(extraData) {
  if (extraData && typeof extraData === 'object') return extraData;
  try {
    const parsed = JSON.parse(extraData || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * מחזיר את השם בסדר "משפחה פרטי", או null אם אין מה לשנות / אי אפשר לדעת בוודאות.
 * משנה רק כששדה שם המשפחה של התלמידה נמצא בסוף השם.
 */
function familyFirstName(name, extraData) {
  const extra = parseExtra(extraData);
  const current = cleanSpaces(name);
  const family = cleanSpaces(extra['שם משפחה'] || extra['משפחה']);
  if (!current || !family) return null;
  if (current === family || current.startsWith(`${family} `)) return null;
  if (!current.endsWith(` ${family}`)) return null;
  const given = current.slice(0, -(family.length + 1)).trim();
  return given ? `${family} ${given}` : null;
}

/** כמה תלמידות עדיין שמורות בסדר "פרטי משפחה" */
function countStudentsToReorder(db) {
  return db.prepare('SELECT name, extra_data FROM students').all()
    .filter(row => familyFirstName(row.name, row.extra_data) !== null).length;
}

/**
 * מסדר מחדש את שמות התלמידות במסד, ומעדכן גם את שם השואלת בהשאלות שלהן
 * (רק השאלות שבהן נשמר בדיוק השם הישן). מחזיר את מספר התלמידות שעודכנו.
 */
function normalizeStudentNameOrder(db) {
  const students = db.prepare('SELECT id_number, name, extra_data FROM students').all();
  const hasLoans = Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'loans'").get());
  const updateStudent = db.prepare('UPDATE students SET name = ? WHERE id_number = ?');
  const updateLoans = hasLoans
    ? db.prepare('UPDATE loans SET borrower_name = ? WHERE borrower_id_number = ? AND borrower_name = ?')
    : null;
  let changed = 0;
  db.transaction(() => {
    for (const student of students) {
      const reordered = familyFirstName(student.name, student.extra_data);
      if (!reordered) continue;
      updateStudent.run(reordered, student.id_number);
      if (updateLoans) updateLoans.run(reordered, student.id_number, student.name);
      changed += 1;
    }
  })();
  return changed;
}

/**
 * חיפוש שם שלא תלוי בסדר המילים: "רחל כהן" ו"כהן רחל" מוצאים את אותה תלמידה.
 * מחזיר תנאי SQL (כל מילה חייבת להופיע בעמודה) ואת הפרמטרים שלו.
 */
function nameSearchCondition(column, query) {
  const words = cleanSpaces(query).split(' ').filter(Boolean).slice(0, 6);
  if (!words.length) return { sql: '0', params: [] };
  return {
    sql: `(${words.map(() => `${column} LIKE ?`).join(' AND ')})`,
    params: words.map(word => `%${word}%`),
  };
}

module.exports = { familyFirstName, countStudentsToReorder, normalizeStudentNameOrder, nameSearchCondition };
