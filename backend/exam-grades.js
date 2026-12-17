'use strict';

/**
 * הזנה ידנית של ציונים — למבחנים שהודפסו בלי ברקוד, ולתיקון ציון בכרטיס התלמידה.
 *
 * ציון נשמר תמיד דרך exam_codes ← exam_grades, כמו בסריקת ברקוד, כדי שכל הדוחות,
 * הממוצעים והגיליונות ימשיכו לעבוד בלי שינוי. אם לתלמידה אין עדיין קוד למבחן
 * (למשל מבחן ישן שלא הופקו לו ברקודים), הקוד נוצר כאן באותו פורמט של הפקת הברקודים.
 */

const MAX_GRADES_PER_REQUEST = 2000;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function encodeExamCode(examId, idNumber) {
  return `EX${examId}-${idNumber}`;
}

/** ריק / null פירושו "מחיקת הציון". אחרת מספר בין 0 ל-100. */
function parseGradeInput(raw) {
  if (raw === null || raw === undefined) return { clear: true };
  const text = String(raw).trim();
  if (text === '') return { clear: true };
  const grade = Number(text);
  if (!Number.isFinite(grade) || grade < 0 || grade > 100) return { error: 'ציון חייב להיות מספר בין 0 ל-100' };
  return { grade };
}

function createExamGrades(db) {
  const getExam = db.prepare('SELECT id, name FROM exams WHERE id = ?');
  const getStudent = db.prepare('SELECT id_number, name FROM students WHERE id_number = ?');
  const getCode = db.prepare('SELECT code FROM exam_codes WHERE exam_id = ? AND id_number = ?');
  const insertCode = db.prepare('INSERT OR IGNORE INTO exam_codes (code, exam_id, id_number) VALUES (?, ?, ?)');
  const upsertGrade = db.prepare(`
    INSERT INTO exam_grades (code, grade, graded_by) VALUES (?, ?, ?)
    ON CONFLICT(code) DO UPDATE SET grade = excluded.grade, graded_by = excluded.graded_by, graded_at = datetime('now')
  `);
  const deleteGrade = db.prepare('DELETE FROM exam_grades WHERE code = ?');
  const getGrade = db.prepare('SELECT grade FROM exam_grades WHERE code = ?');

  function ensureCode(examId, idNumber) {
    const existing = getCode.get(examId, idNumber);
    if (existing) return existing.code;
    insertCode.run(encodeExamCode(examId, idNumber), examId, idNumber);
    return getCode.get(examId, idNumber).code;
  }

  /**
   * שמירת רשימת ציונים למבחן אחד.
   * entries: [{ id_number, grade }] — grade ריק/null מוחק ציון קיים.
   * הכל או כלום: אם שורה אחת לא תקינה, שום ציון לא נשמר.
   */
  function saveExamGrades(examId, entries, userId) {
    const exam = getExam.get(examId);
    if (!exam) throw httpError(404, 'המבחן לא נמצא');
    if (!Array.isArray(entries) || !entries.length) throw httpError(400, 'לא נשלחו ציונים לשמירה');
    if (entries.length > MAX_GRADES_PER_REQUEST) throw httpError(400, 'יותר מדי ציונים בבקשה אחת');

    const seen = new Set();
    const prepared = [];
    const invalid = [];
    for (const entry of entries) {
      const idNumber = String(entry?.id_number ?? '').trim();
      if (!idNumber || seen.has(idNumber)) continue;
      seen.add(idNumber);
      const student = getStudent.get(idNumber);
      if (!student) { invalid.push({ id_number: idNumber, error: 'תלמידה לא נמצאה' }); continue; }
      const parsed = parseGradeInput(entry.grade);
      if (parsed.error) { invalid.push({ id_number: idNumber, name: student.name, error: parsed.error }); continue; }
      prepared.push({ idNumber, ...parsed });
    }
    if (invalid.length) {
      const error = httpError(400, `יש ${invalid.length} ציונים לא תקינים. ציון חייב להיות מספר בין 0 ל-100.`);
      error.invalid = invalid;
      throw error;
    }

    let saved = 0;
    let cleared = 0;
    db.transaction(() => {
      for (const item of prepared) {
        if (item.clear) {
          const code = getCode.get(exam.id, item.idNumber)?.code;
          if (code && getGrade.get(code)) { deleteGrade.run(code); cleared++; }
          continue;
        }
        upsertGrade.run(ensureCode(exam.id, item.idNumber), item.grade, userId || null);
        saved++;
      }
    })();
    return { exam, saved, cleared };
  }

  /** ציון אחד לתלמידה אחת (מכרטיס התלמידה). */
  function saveStudentGrade(examId, idNumber, rawGrade, userId) {
    const parsed = parseGradeInput(rawGrade);
    if (parsed.error) throw httpError(400, parsed.error);
    if (!getStudent.get(String(idNumber))) throw httpError(404, 'התלמידה לא נמצאה');
    const result = saveExamGrades(examId, [{ id_number: idNumber, grade: rawGrade }], userId);
    return { ...result, grade: parsed.clear ? null : parsed.grade };
  }

  return { saveExamGrades, saveStudentGrade };
}

module.exports = { createExamGrades, parseGradeInput, encodeExamCode, MAX_GRADES_PER_REQUEST };
