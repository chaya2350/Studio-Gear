// דוח נוכחות לתלמידות: אחוזי נוכחות בקודש ובמסלול, השוואה לסף שהגדירה המזכירה,
// וגיבוי של מכתבי התרעה / נזיפה שהופקו. היעדרות בחופשה מאושרת (חתונה / אירוסין)
// אינה נספרת, בדיוק כמו בשאר המערכת.

const { excusedAbsenceDates, getFamilyLeaveSettings, getCustomEventDates, getAllCustomEventDates } = require('./family-event-leave');

const THRESHOLDS_KEY = 'attendance_thresholds';
const DEFAULT_THRESHOLDS = Object.freeze({ kodesh_min_pct: 80, track_min_pct: 80, warning_margin_pct: 5 });
const REPORT_CATEGORIES = ['קודש', 'מסלול'];
const LETTER_CATEGORIES = [...REPORT_CATEGORIES, 'כללי'];
const LETTER_TYPES = Object.freeze({ warning: 'מכתב התרעה', reprimand: 'מכתב נזיפה' });

function wholeNumber(value, field, min, max) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${field} צריך להיות מספר שלם בין ${min} ל־${max}`);
  }
  return number;
}

function normalizeThresholds(input) {
  const source = input && typeof input === 'object' ? input : {};
  return {
    kodesh_min_pct: wholeNumber(source.kodesh_min_pct ?? DEFAULT_THRESHOLDS.kodesh_min_pct, 'אחוז הנוכחות המינימלי בקודש', 0, 100),
    track_min_pct: wholeNumber(source.track_min_pct ?? DEFAULT_THRESHOLDS.track_min_pct, 'אחוז הנוכחות המינימלי במסלול', 0, 100),
    warning_margin_pct: wholeNumber(source.warning_margin_pct ?? DEFAULT_THRESHOLDS.warning_margin_pct, 'טווח ההתראה (נקודות אחוז)', 0, 50),
  };
}

function getAttendanceThresholds(db) {
  const row = db.prepare('SELECT setting_value FROM schedule_settings WHERE setting_key = ?').get(THRESHOLDS_KEY);
  if (!row) return { ...DEFAULT_THRESHOLDS };
  try {
    return normalizeThresholds(JSON.parse(row.setting_value));
  } catch {
    return { ...DEFAULT_THRESHOLDS };
  }
}

function saveAttendanceThresholds(db, input) {
  const thresholds = normalizeThresholds(input);
  db.prepare(`
    INSERT INTO schedule_settings (setting_key, setting_value) VALUES (?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
  `).run(THRESHOLDS_KEY, JSON.stringify(thresholds));
  return thresholds;
}

// אותו סיווג שמשמש את דף התלמידה בצד הלקוח
function attendanceCategory(subject, track) {
  const normalized = String(subject || '').toLocaleLowerCase('he');
  if (/תפילה|שחרית|מנחה|ערבית/.test(normalized)) return 'תפילה';
  if (/קודש|גמרא|תנ.?ך|הלכה|חסידות|יהדות/.test(normalized)) return 'קודש';
  const tracks = String(track || '').split(/[,/|]/).map(t => t.trim()).filter(Boolean);
  if (/מסלול/.test(normalized) || tracks.some(t => normalized.includes(t.toLocaleLowerCase('he')))) return 'מסלול';
  return null;
}

function statusFor(pct, minPct, marginPct) {
  if (pct === null) return 'none';
  if (pct < minPct) return 'exceeded';
  if (pct < minPct + marginPct) return 'near';
  return 'ok';
}

// טוען פעם אחת את כל השיעורים והרישומים (משמש את הדוח הכללי ואת דף התלמידה)
function loadAttendanceData(db) {
  const sessions = db.prepare(`
    SELECT id, lesson_date, subject, class_year, class_parallel FROM attendance_sessions
  `).all();
  const recordsBySession = new Map();
  for (const r of db.prepare('SELECT session_id, id_number, status FROM attendance_records').all()) {
    if (!recordsBySession.has(r.session_id)) recordsBySession.set(r.session_id, new Map());
    recordsBySession.get(r.session_id).set(r.id_number, r.status);
  }
  return { sessions, recordsBySession };
}

// שיעורי הכיתה של תלמידה, עם סטטוס הרישום שלה בכל שיעור (present כברירת מחדל)
function sessionsForStudent(student, data) {
  const parallel = student.parallel || '';
  return data.sessions
    .filter(s => s.class_year === student.year && (s.class_parallel || '') === parallel)
    .map(s => ({
      lesson_date: s.lesson_date,
      subject: s.subject,
      status: data.recordsBySession.get(s.id)?.get(student.id_number) || 'present',
    }));
}

// סיכום לתלמידה אחת לפי קודש / מסלול ולפי סף הנוכחות
function summarizeStudent(student, sessions, thresholds, leaveSettings, customDates) {
  const absentDates = sessions.filter(s => s.status === 'absent').map(s => s.lesson_date);
  const excusedMap = excusedAbsenceDates(student, absentDates, leaveSettings, customDates);

  const counts = Object.fromEntries(REPORT_CATEGORIES.map(c => [c, { total: 0, absent: 0, excused: 0 }]));
  let overallTotal = 0;
  let overallAbsent = 0;

  for (const session of sessions) {
    const category = attendanceCategory(session.subject, student.track);
    const isExcused = session.status === 'absent' && excusedMap.has(session.lesson_date);
    if (isExcused) {
      if (category && counts[category]) counts[category].excused++;
      continue;
    }
    overallTotal++;
    if (session.status === 'absent') overallAbsent++;
    if (category && counts[category]) {
      counts[category].total++;
      if (session.status === 'absent') counts[category].absent++;
    }
  }

  const categories = {};
  for (const cat of REPORT_CATEGORIES) {
    const c = counts[cat];
    const minPct = cat === 'קודש' ? thresholds.kodesh_min_pct : thresholds.track_min_pct;
    const pct = c.total > 0 ? Math.round((1 - c.absent / c.total) * 100) : null;
    categories[cat] = {
      total: c.total,
      absent: c.absent,
      excused: c.excused,
      pct,
      min_pct: minPct,
      status: statusFor(pct, minPct, thresholds.warning_margin_pct),
    };
  }

  return {
    categories,
    overall_pct: overallTotal > 0 ? Math.round((1 - overallAbsent / overallTotal) * 100) : null,
    excused_days: [...excusedMap].map(([date, reason]) => ({ date, reason })),
  };
}

function letterRows(db, idNumber) {
  return db.prepare(`
    SELECT id, id_number, letter_type, category, pct_at_issue, issued_at, issued_by_name, note
    FROM attendance_letters
    WHERE id_number = ?
    ORDER BY issued_at DESC, id DESC
  `).all(idNumber);
}

// נתונים לתלמידה בודדת — לדף התלמידה
// סף אישי לתלמידה: ערך שאינו null גובר על ברירת המחדל הכללית
function effectiveThresholds(defaults, override) {
  return {
    kodesh_min_pct: override?.kodesh_min_pct ?? defaults.kodesh_min_pct,
    track_min_pct: override?.track_min_pct ?? defaults.track_min_pct,
    warning_margin_pct: defaults.warning_margin_pct,
  };
}

function getStudentThresholdOverride(db, idNumber) {
  const row = db.prepare('SELECT kodesh_min_pct, track_min_pct FROM student_attendance_thresholds WHERE id_number = ?').get(idNumber);
  return { kodesh_min_pct: row?.kodesh_min_pct ?? null, track_min_pct: row?.track_min_pct ?? null };
}

function getAllStudentThresholdOverrides(db) {
  return new Map(db.prepare('SELECT id_number, kodesh_min_pct, track_min_pct FROM student_attendance_thresholds').all()
    .map(r => [r.id_number, { kodesh_min_pct: r.kodesh_min_pct, track_min_pct: r.track_min_pct }]));
}

// null / ריק = חזרה לברירת המחדל
function saveStudentThresholdOverride(db, idNumber, input) {
  const optional = (value, field) => {
    if (value === null || value === undefined || value === '') return null;
    return wholeNumber(value, field, 0, 100);
  };
  const override = {
    kodesh_min_pct: optional(input?.kodesh_min_pct, 'אחוז הנוכחות האישי בקודש'),
    track_min_pct: optional(input?.track_min_pct, 'אחוז הנוכחות האישי במסלול'),
  };
  if (override.kodesh_min_pct === null && override.track_min_pct === null) {
    db.prepare('DELETE FROM student_attendance_thresholds WHERE id_number = ?').run(idNumber);
  } else {
    db.prepare(`
      INSERT INTO student_attendance_thresholds (id_number, kodesh_min_pct, track_min_pct) VALUES (?, ?, ?)
      ON CONFLICT(id_number) DO UPDATE SET kodesh_min_pct = excluded.kodesh_min_pct, track_min_pct = excluded.track_min_pct
    `).run(idNumber, override.kodesh_min_pct, override.track_min_pct);
  }
  return override;
}

function getStudentAttendanceDetails(db, student, data = loadAttendanceData(db)) {
  const override = getStudentThresholdOverride(db, student.id_number);
  const thresholds = effectiveThresholds(getAttendanceThresholds(db), override);
  const summary = summarizeStudent(student, sessionsForStudent(student, data), thresholds, getFamilyLeaveSettings(db), getCustomEventDates(db, student.id_number));
  return {
    thresholds,
    threshold_override: override,
    categories: summary.categories,
    overall_pct: summary.overall_pct,
    letters: letterRows(db, student.id_number),
  };
}

// דוח כללי לכל התלמידות שיש להן שיעורים
function buildAttendanceReport(db) {
  const defaults = getAttendanceThresholds(db);
  const overrides = getAllStudentThresholdOverrides(db);
  const leaveSettings = getFamilyLeaveSettings(db);
  const data = loadAttendanceData(db);
  const customDatesByStudent = getAllCustomEventDates(db);

  const lettersByStudent = new Map(db.prepare(`
    SELECT id_number, COUNT(*) AS count, MAX(issued_at) AS last_at FROM attendance_letters GROUP BY id_number
  `).all().map(row => [row.id_number, row]));

  const rows = [];
  for (const student of db.prepare('SELECT * FROM students').all()) {
    const sessions = sessionsForStudent(student, data);
    if (!sessions.length) continue;
    const override = overrides.get(student.id_number) || { kodesh_min_pct: null, track_min_pct: null };
    const thresholds = effectiveThresholds(defaults, override);
    const summary = summarizeStudent(student, sessions, thresholds, leaveSettings, customDatesByStudent.get(student.id_number) || {});
    const letters = lettersByStudent.get(student.id_number);
    rows.push({
      id_number: student.id_number,
      name: student.name,
      threshold_override: override,
      class_year: student.year,
      class_parallel: student.parallel || null,
      class_name: student.class_name || student.year || '',
      track: student.track || null,
      categories: summary.categories,
      overall_pct: summary.overall_pct,
      letters_count: letters?.count || 0,
      last_letter_at: letters?.last_at || null,
    });
  }

  rows.sort((a, b) => a.class_name.localeCompare(b.class_name, 'he') || a.name.localeCompare(b.name, 'he'));

  const average = values => {
    const present = values.filter(v => v !== null);
    return present.length ? Math.round(present.reduce((a, b) => a + b, 0) / present.length) : null;
  };
  const averages = { overall: average(rows.map(r => r.overall_pct)) };
  const counts = {};
  for (const cat of REPORT_CATEGORIES) {
    averages[cat] = average(rows.map(r => r.categories[cat].pct));
    counts[cat] = { exceeded: 0, near: 0, ok: 0, none: 0 };
    for (const r of rows) counts[cat][r.categories[cat].status]++;
  }

  return { thresholds: defaults, generated_at: new Date().toISOString(), averages, counts, students: rows };
}

function issueAttendanceLetter(db, { id_number, letter_type, category, note }, issuedByName) {
  if (!LETTER_TYPES[letter_type]) throw new Error('סוג מכתב לא מוכר');
  if (!LETTER_CATEGORIES.includes(category)) throw new Error('קטגוריה לא מוכרת');
  const student = db.prepare('SELECT * FROM students WHERE id_number = ?').get(String(id_number || ''));
  if (!student) throw new Error('תלמידה לא נמצאה');

  const details = getStudentAttendanceDetails(db, student);
  const pct = category === 'כללי' ? details.overall_pct : (details.categories[category]?.pct ?? null);
  const cleanNote = String(note || '').trim().slice(0, 300) || null;

  const result = db.prepare(`
    INSERT INTO attendance_letters (id_number, letter_type, category, pct_at_issue, issued_by_name, note)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(student.id_number, letter_type, category, pct, issuedByName || null, cleanNote);
  return db.prepare('SELECT * FROM attendance_letters WHERE id = ?').get(result.lastInsertRowid);
}

function ensureLettersTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_attendance_thresholds (
      id_number TEXT PRIMARY KEY,
      kodesh_min_pct INTEGER,
      track_min_pct INTEGER
    );
    CREATE TABLE IF NOT EXISTS attendance_letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_number TEXT NOT NULL,
      letter_type TEXT NOT NULL,
      category TEXT NOT NULL,
      pct_at_issue INTEGER,
      issued_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      issued_by_name TEXT,
      note TEXT
    );
    CREATE INDEX IF NOT EXISTS attendance_letters_student_idx ON attendance_letters(id_number);
  `);
}

module.exports = {
  LETTER_TYPES,
  LETTER_CATEGORIES,
  DEFAULT_THRESHOLDS,
  normalizeThresholds,
  getAttendanceThresholds,
  saveAttendanceThresholds,
  saveStudentThresholdOverride,
  getStudentAttendanceDetails,
  buildAttendanceReport,
  issueAttendanceLetter,
  ensureLettersTable,
};
