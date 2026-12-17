'use strict';

/**
 * הזנה ידנית של ציונים — למבחנים שהודפסו בלי ברקוד, ולתיקון ציון בכרטיס התלמידה.
 *
 * ציון נשמר תמיד דרך exam_codes ← exam_grades, כמו בסריקת ברקוד, כדי שכל הדוחות,
 * הממוצעים והגיליונות ימשיכו לעבוד בלי שינוי. אם לתלמידה אין עדיין קוד למבחן
 * (למשל מבחן ישן שלא הופקו לו ברקודים), הקוד נוצר כאן באותו פורמט של הפקת הברקודים.
 *
 * כל ציון שנוסף, השתנה או נמחק נרשם גם כמודעה בלוח המודעות האישי של התלמידה
 * (נראית לצוות ולתלמידה). שמירה חוזרת של אותו ציון לא יוצרת מודעה.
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

function formatGrade(grade) {
  return Number.isInteger(grade) ? String(grade) : String(Number(grade.toFixed(2)));
}

/** נוסח המודעה ללוח המודעות של התלמידה. null = אין שינוי. */
function buildGradeNotice(examName, oldGrade, newGrade) {
  const name = String(examName || 'מבחן');
  if (oldGrade === newGrade) return null;
  if (newGrade === null) return { title: `ציון נמחק: ${name}`, body: `הציון במבחן "${name}" (${formatGrade(oldGrade)}) נמחק.` };
  if (oldGrade === null) return { title: `ציון חדש: ${name}`, body: `נוסף ציון במבחן "${name}": ${formatGrade(newGrade)}.` };
  return { title: `ציון עודכן: ${name}`, body: `הציון במבחן "${name}" עודכן מ־${formatGrade(oldGrade)} ל־${formatGrade(newGrade)}.` };
}

function defaultToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
}

function createExamGrades(db, { today = defaultToday } = {}) {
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
  const insertNotice = db.prepare(`
    INSERT INTO student_notices (id_number, title, body, notice_date, visibility, created_by)
    VALUES (?, ?, ?, ?, 'all', ?)
  `);

  function postNotice(examName, idNumber, oldGrade, newGrade, userId) {
    const notice = buildGradeNotice(examName, oldGrade, newGrade);
    if (notice) insertNotice.run(idNumber, notice.title, notice.body, today(), userId || null);
  }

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
          const previous = code ? getGrade.get(code) : null;
          if (previous) {
            deleteGrade.run(code);
            cleared++;
            postNotice(exam.name, item.idNumber, previous.grade, null, userId);
          }
          continue;
        }
        const code = ensureCode(exam.id, item.idNumber);
        const previous = getGrade.get(code);
        upsertGrade.run(code, item.grade, userId || null);
        saved++;
        postNotice(exam.name, item.idNumber, previous ? previous.grade : null, item.grade, userId);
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

module.exports = { createExamGrades, parseGradeInput, buildGradeNotice, encodeExamCode, MAX_GRADES_PER_REQUEST };
