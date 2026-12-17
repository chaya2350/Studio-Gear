// אחוזי נוכחות נדרשים, ימי חופשה מאושרים ומכתבי התרעה.
// המזכירה קובעת פעם אחת לכל הסמינר כמה אחוזי נוכחות נדרשים בקודש וכמה במסלול,
// והמערכת מחשבת לכל תלמידה את הנוכחות שלה מתוך הנוכחות שנסרקה.
// היעדרות ביום חופשה מאושר (חתונה, אירוסין, או יום שהוזן ידנית) אינה נספרת.

const { excusedAbsenceDates } = require('./family-event-leave');

const SETTING_KEY = 'attendance_thresholds';

const CATEGORY_LABELS = Object.freeze({ kodesh: 'קודש', track: 'מסלול', prayer: 'תפילה' });
const THRESHOLD_CATEGORIES = Object.freeze(['kodesh', 'track']);

const LETTER_TYPES = Object.freeze({
  warning: 'מכתב התרעה',
  reprimand: 'מכתב נזיפה',
  final: 'התראה אחרונה'
});

const DEFAULT_THRESHOLDS = Object.freeze({
  kodesh: 85,
  track: 80,
  near_margin: 5
});

const MAX_LEAVE_RANGE_DAYS = 60;

function initializeAttendanceThresholds(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS attendance_approved_leave (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_number TEXT NOT NULL REFERENCES students(id_number) ON DELETE CASCADE,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS attendance_approved_leave_student_idx ON attendance_approved_leave(id_number);

    CREATE TABLE IF NOT EXISTS attendance_letters (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_number TEXT NOT NULL REFERENCES students(id_number) ON DELETE CASCADE,
      letter_type TEXT NOT NULL CHECK (letter_type IN ('warning','reprimand','final')),
      category TEXT NOT NULL CHECK (category IN ('kodesh','track','overall','subject')),
      subject TEXT,
      attendance_pct INTEGER,
      required_pct INTEGER,
      note TEXT,
      issued_date TEXT NOT NULL,
      notice_id INTEGER REFERENCES student_notices(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS attendance_letters_student_idx ON attendance_letters(id_number);
  `);
}

// ── הגדרות ─────────────────────────────────────────────

function percent(value, field, { min = 0, max = 100 } = {}) {
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${field} צריך להיות מספר שלם בין ${min} ל־${max}`);
  }
  return number;
}

function normalizeThresholds(input) {
  const source = input && typeof input === 'object' ? input : {};
  return {
    kodesh: percent(source.kodesh ?? DEFAULT_THRESHOLDS.kodesh, 'אחוז הנוכחות הנדרש בקודש'),
    track: percent(source.track ?? DEFAULT_THRESHOLDS.track, 'אחוז הנוכחות הנדרש במסלול'),
    near_margin: percent(source.near_margin ?? DEFAULT_THRESHOLDS.near_margin, 'טווח "קרובה לחריגה"', { max: 30 })
  };
}

function getThresholds(db) {
  const row = db.prepare('SELECT setting_value FROM schedule_settings WHERE setting_key = ?').get(SETTING_KEY);
  if (!row) return { ...DEFAULT_THRESHOLDS };
  try {
    return normalizeThresholds(JSON.parse(row.setting_value));
  } catch {
    return { ...DEFAULT_THRESHOLDS };
  }
}

function saveThresholds(db, input) {
  const thresholds = normalizeThresholds(input);
  db.prepare(`
    INSERT INTO schedule_settings (setting_key, setting_value) VALUES (?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
  `).run(SETTING_KEY, JSON.stringify(thresholds));
  return thresholds;
}

// ── סיווג שיעורים ──────────────────────────────────────

function studentTracks(track) {
  return String(track || '').split(/[,/|]/).map(t => t.trim().toLocaleLowerCase('he')).filter(Boolean);
}

/**
 * מסווג שיעור לקודש / מסלול / תפילה לפי שם המקצוע — אותו כלל שמשמש בגיליון הציונים.
 * שיעור כיתה שאינו מסלול ואינו תפילה נחשב קודש.
 */
function categorizeSubject(subject, track) {
  const normalized = String(subject || '').toLocaleLowerCase('he');
  if (/תפילה|שחרית|מנחה|ערבית/.test(normalized)) return 'prayer';
  if (/קודש|גמרא|תנ.?ך|הלכה|חסידות|יהדות/.test(normalized)) return 'kodesh';
  if (/מסלול/.test(normalized) || studentTracks(track).some(t => normalized.includes(t))) return 'track';
  return 'kodesh';
}

// ── ימי חופשה מאושרים ─────────────────────────────────

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function daysBetween(from, to) {
  return Math.round((new Date(`${to}T12:00:00Z`) - new Date(`${from}T12:00:00Z`)) / 86400000);
}

function validateLeave(input) {
  const from = input?.from_date;
  const to = input?.to_date || from;
  const reason = String(input?.reason || '').trim();
  if (!isIsoDate(from) || !isIsoDate(to)) throw new Error('יש לבחור תאריך תקין');
  if (to < from) throw new Error('תאריך הסיום לפני תאריך ההתחלה');
  if (daysBetween(from, to) >= MAX_LEAVE_RANGE_DAYS) throw new Error(`אפשר לאשר עד ${MAX_LEAVE_RANGE_DAYS} ימים ברצף`);
  if (!reason) throw new Error('יש לכתוב סיבה לחופשה');
  if (reason.length > 200) throw new Error('הסיבה ארוכה מדי');
  return { from_date: from, to_date: to, reason };
}

function listApprovedLeave(db, idNumber) {
  return db.prepare(`
    SELECT l.id, l.id_number, l.from_date, l.to_date, l.reason, l.created_at, u.name AS created_by_name
    FROM attendance_approved_leave l LEFT JOIN users u ON u.id = l.created_by
    WHERE l.id_number = ? ORDER BY l.from_date DESC, l.id DESC
  `).all(idNumber);
}

function addApprovedLeave(db, idNumber, input, createdBy = null) {
  const leave = validateLeave(input);
  const result = db.prepare(`
    INSERT INTO attendance_approved_leave (id_number, from_date, to_date, reason, created_by)
    VALUES (?, ?, ?, ?, ?)
  `).run(idNumber, leave.from_date, leave.to_date, leave.reason, createdBy);
  return { id: Number(result.lastInsertRowid), id_number: idNumber, ...leave };
}

/** Map של תאריך -> סיבה, לתאריכי היעדרות שנופלים בחופשה מאושרת. */
function excusedByLeave(leaves, absenceDates) {
  const excused = new Map();
  for (const date of absenceDates) {
    const leave = leaves.find(l => date >= l.from_date && date <= l.to_date);
    if (leave) excused.set(date, leave.reason);
  }
  return excused;
}

// ── חישוב נוכחות ───────────────────────────────────────

function emptyBucket() {
  return { total: 0, absent: 0, late: 0, excused: 0, pct: null };
}

function finishBucket(bucket) {
  bucket.pct = bucket.total > 0 ? Math.round((1 - bucket.absent / bucket.total) * 100) : null;
  return bucket;
}

/**
 * sessions: [{ lesson_date, subject, status: 'present'|'absent'|'late' }]
 * מחזיר את הנוכחות לפי תחום, אחרי הורדת ימי חופשה מאושרים (חתונה/אירוסין/ידני).
 * הסטטוס של שיעור שהיעדרותו מאושרת משתנה ל־'excused'.
 */
function computeStudentAttendance(student, sessions, { familyLeaveSettings, leaves = [] } = {}) {
  const absenceDates = sessions.filter(s => s.status === 'absent').map(s => s.lesson_date);
  const excused = excusedAbsenceDates(student, absenceDates, familyLeaveSettings);
  for (const [date, reason] of excusedByLeave(leaves, absenceDates)) {
    if (!excused.has(date)) excused.set(date, reason);
  }

  const categories = { kodesh: emptyBucket(), track: emptyBucket(), prayer: emptyBucket() };
  const overall = emptyBucket();
  const subjects = new Map();
  for (const session of sessions) {
    if (session.status === 'absent' && excused.has(session.lesson_date)) {
      session.status = 'excused';
      session.excused_reason = excused.get(session.lesson_date);
    }
    const category = categorizeSubject(session.subject, student?.track);
    session.category = category;
    const subjectName = session.subject || 'כללי';
    if (!subjects.has(subjectName)) subjects.set(subjectName, { subject: subjectName, category, ...emptyBucket() });
    for (const bucket of [categories[category], overall, subjects.get(subjectName)]) {
      if (session.status === 'excused') { bucket.excused++; continue; }
      bucket.total++;
      if (session.status === 'absent') bucket.absent++;
      if (session.status === 'late') bucket.late++;
    }
  }
  for (const bucket of Object.values(categories)) finishBucket(bucket);
  finishBucket(overall);
  for (const bucket of subjects.values()) finishBucket(bucket);

  return {
    categories,
    overall,
    subjects: [...subjects.values()].sort((a, b) => a.subject.localeCompare(b.subject, 'he')),
    excused_days: [...excused].sort(([a], [b]) => a.localeCompare(b)).map(([date, reason]) => ({ date, reason }))
  };
}

/** 'ok' | 'near' | 'below' | 'no_data' */
function thresholdStatus(pct, required, nearMargin) {
  if (pct === null || pct === undefined) return 'no_data';
  if (pct < required) return 'below';
  if (pct < required + nearMargin) return 'near';
  return 'ok';
}

const STATUS_RANK = { below: 3, near: 2, ok: 1, no_data: 0 };

/** הסף שחל על שיעור: מסלול — סף המסלול; קודש ותפילה — סף הקודש. */
function requiredForCategory(category, thresholds) {
  return category === 'track' ? thresholds.track : thresholds.kodesh;
}

/**
 * בודק כל תחום (קודש / מסלול) וכל שיעור בנפרד מול האחוז הנדרש.
 * מצב התלמידה הוא החמור מביניהם — חריגה בשיעור אחד מספיקה.
 */
function evaluateThresholds(categories, thresholds, subjects = []) {
  const result = {};
  let worst = 'no_data';
  const consider = status => { if (STATUS_RANK[status] > STATUS_RANK[worst]) worst = status; };
  for (const key of THRESHOLD_CATEGORIES) {
    const status = thresholdStatus(categories[key]?.pct, thresholds[key], thresholds.near_margin);
    result[key] = { required_pct: thresholds[key], status };
    consider(status);
  }
  const bySubject = subjects.map(subject => {
    const required = requiredForCategory(subject.category, thresholds);
    const status = thresholdStatus(subject.pct, required, thresholds.near_margin);
    consider(status);
    return { subject: subject.subject, category: subject.category, pct: subject.pct, required_pct: required, status };
  });
  return {
    by_category: result,
    by_subject: bySubject,
    subjects_below: bySubject.filter(s => s.status === 'below'),
    subjects_near: bySubject.filter(s => s.status === 'near'),
    status: worst
  };
}

function loadSessionsByClass(db) {
  const sessions = db.prepare(`
    SELECT id, lesson_date, subject, class_year, class_parallel FROM attendance_sessions
  `).all();
  const byClass = new Map();
  for (const s of sessions) {
    const key = `${s.class_year}|${s.class_parallel}`;
    if (!byClass.has(key)) byClass.set(key, []);
    byClass.get(key).push(s);
  }
  return byClass;
}

function loadRecordsByStudent(db) {
  const byStudent = new Map();
  for (const r of db.prepare('SELECT session_id, id_number, status FROM attendance_records').all()) {
    if (!byStudent.has(r.id_number)) byStudent.set(r.id_number, new Map());
    byStudent.get(r.id_number).set(r.session_id, r.status);
  }
  return byStudent;
}

function loadLeavesByStudent(db) {
  const byStudent = new Map();
  for (const l of db.prepare('SELECT id_number, from_date, to_date, reason FROM attendance_approved_leave').all()) {
    if (!byStudent.has(l.id_number)) byStudent.set(l.id_number, []);
    byStudent.get(l.id_number).push(l);
  }
  return byStudent;
}

function latestLettersByStudent(db) {
  const latest = new Map();
  const rows = db.prepare(`
    SELECT id, id_number, letter_type, category, subject, attendance_pct, required_pct, issued_date
    FROM attendance_letters ORDER BY issued_date ASC, id ASC
  `).all();
  for (const row of rows) {
    const entry = latest.get(row.id_number) || { count: 0, last: null };
    entry.count++;
    entry.last = { ...row, label: LETTER_TYPES[row.letter_type] };
    latest.set(row.id_number, entry);
  }
  return latest;
}

/** סקירת נוכחות לכל התלמידות הפעילות (בלי בוגרות). */
function attendanceOverview(db, { familyLeaveSettings, thresholds = getThresholds(db) } = {}) {
  const students = db.prepare(`
    SELECT id_number, name, year, parallel, track, wedding_date, engagement_date
    FROM students WHERE COALESCE(TRIM(year), '') != 'בוגרות'
  `).all();
  const sessionsByClass = loadSessionsByClass(db);
  const recordsByStudent = loadRecordsByStudent(db);
  const leavesByStudent = loadLeavesByStudent(db);
  const letters = latestLettersByStudent(db);

  // נוכחות לכל שיעור (מקצוע + כיתה), מצטברת מכל התלמידות
  const lessons = new Map();
  const rows = students.map(student => {
    const classSessions = sessionsByClass.get(`${student.year}|${student.parallel || ''}`) || [];
    const records = recordsByStudent.get(student.id_number) || new Map();
    const sessions = classSessions.map(s => ({
      lesson_date: s.lesson_date, subject: s.subject, status: records.get(s.id) || 'present'
    }));
    const computed = computeStudentAttendance(student, sessions, {
      familyLeaveSettings, leaves: leavesByStudent.get(student.id_number) || []
    });
    const evaluation = evaluateThresholds(computed.categories, thresholds, computed.subjects);
    const className = `${student.year || ''}|${student.parallel || ''}`;
    for (const subject of computed.subjects) {
      const key = `${subject.subject}|${className}`;
      if (!lessons.has(key)) {
        lessons.set(key, {
          subject: subject.subject, category: subject.category, class_year: student.year, class_parallel: student.parallel,
          students: 0, total: 0, absent: 0, late: 0, excused: 0, below: 0, near: 0
        });
      }
      const lesson = lessons.get(key);
      lesson.students++;
      lesson.total += subject.total;
      lesson.absent += subject.absent;
      lesson.late += subject.late;
      lesson.excused += subject.excused;
    }
    for (const s of evaluation.subjects_below) lessons.get(`${s.subject}|${className}`).below++;
    for (const s of evaluation.subjects_near) lessons.get(`${s.subject}|${className}`).near++;
    const letterInfo = letters.get(student.id_number);
    return {
      id_number: student.id_number,
      name: student.name,
      class_year: student.year,
      class_parallel: student.parallel,
      track: student.track,
      kodesh: { ...computed.categories.kodesh, ...evaluation.by_category.kodesh },
      track_attendance: { ...computed.categories.track, ...evaluation.by_category.track },
      overall: computed.overall,
      excused_days: computed.excused_days.length,
      subjects_below: evaluation.subjects_below,
      subjects_near: evaluation.subjects_near,
      status: evaluation.status,
      letters_count: letterInfo?.count || 0,
      last_letter: letterInfo?.last || null
    };
  });

  const withData = rows.filter(r => r.overall.pct !== null);
  const average = key => {
    const values = rows.map(r => r[key].pct).filter(v => v !== null);
    return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
  };
  return {
    thresholds,
    summary: {
      students: rows.length,
      with_data: withData.length,
      average_kodesh: average('kodesh'),
      average_track: average('track_attendance'),
      average_overall: average('overall'),
      below: rows.filter(r => r.status === 'below').length,
      near: rows.filter(r => r.status === 'near').length
    },
    students: rows,
    lessons: [...lessons.values()].map(lesson => ({
      ...lesson,
      sessions: lesson.students ? Math.round((lesson.total + lesson.excused) / lesson.students) : 0,
      pct: lesson.total > 0 ? Math.round((1 - lesson.absent / lesson.total) * 100) : null
    })).sort((a, b) => (a.pct ?? 101) - (b.pct ?? 101) || a.subject.localeCompare(b.subject, 'he'))
  };
}

// ── מכתבים ─────────────────────────────────────────────

function letterArea(category, subject) {
  if (category === 'subject') return `בשיעור ${subject}`;
  return category === 'overall' ? 'בשיעורים' : `ב${CATEGORY_LABELS[category]}`;
}

function letterNoticeText(letterType, category, pct, required, subject = null) {
  const label = LETTER_TYPES[letterType];
  const area = letterArea(category, subject);
  const numbers = pct === null || pct === undefined
    ? ''
    : ` אחוז הנוכחות ${area} עומד על ${pct}%${required ? `, והנדרש הוא ${required}%` : ''}.`;
  return {
    title: `נשלח ${label}`,
    body: `נשלח אלייך ${label} בעניין הנוכחות ${area}.${numbers} יש לפנות למזכירות.`
  };
}

function issueLetter(db, idNumber, input, { createdBy = null, today, thresholds, attendance } = {}) {
  const letterType = String(input?.letter_type || '');
  if (!LETTER_TYPES[letterType]) throw new Error('סוג מכתב לא מוכר');
  const category = String(input?.category || 'overall');
  if (![...THRESHOLD_CATEGORIES, 'overall', 'subject'].includes(category)) throw new Error('תחום לא מוכר');
  const note = String(input?.note || '').trim().slice(0, 1000) || null;
  let subject = null;
  let pct;
  let required;
  if (category === 'subject') {
    const found = (attendance?.subjects || []).find(s => s.subject === String(input?.subject || ''));
    if (!found) throw new Error('השיעור לא נמצא בנוכחות של התלמידה');
    subject = found.subject;
    pct = found.pct;
    required = thresholds ? requiredForCategory(found.category, thresholds) : null;
  } else {
    pct = category === 'overall' ? attendance?.overall?.pct : attendance?.categories?.[category]?.pct;
    required = category === 'overall' ? null : thresholds?.[category];
  }
  const notify = input?.notify_student !== false;

  return db.transaction(() => {
    let noticeId = null;
    if (notify) {
      const text = letterNoticeText(letterType, category, pct, required, subject);
      noticeId = Number(db.prepare(`
        INSERT INTO student_notices (id_number, title, body, notice_date, visibility, created_by)
        VALUES (?, ?, ?, ?, 'all', ?)
      `).run(idNumber, text.title, text.body, today, createdBy).lastInsertRowid);
    }
    const result = db.prepare(`
      INSERT INTO attendance_letters (id_number, letter_type, category, subject, attendance_pct, required_pct, note, issued_date, notice_id, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(idNumber, letterType, category, subject, pct ?? null, required ?? null, note, today, noticeId, createdBy);
    return db.prepare('SELECT * FROM attendance_letters WHERE id = ?').get(result.lastInsertRowid);
  })();
}

function listLetters(db, idNumber) {
  return db.prepare(`
    SELECT a.*, u.name AS created_by_name FROM attendance_letters a
    LEFT JOIN users u ON u.id = a.created_by
    WHERE a.id_number = ? ORDER BY a.issued_date DESC, a.id DESC
  `).all(idNumber).map(l => ({ ...l, label: LETTER_TYPES[l.letter_type] }));
}

module.exports = {
  CATEGORY_LABELS,
  LETTER_TYPES,
  DEFAULT_THRESHOLDS,
  initializeAttendanceThresholds,
  normalizeThresholds,
  getThresholds,
  saveThresholds,
  categorizeSubject,
  validateLeave,
  listApprovedLeave,
  addApprovedLeave,
  excusedByLeave,
  computeStudentAttendance,
  thresholdStatus,
  evaluateThresholds,
  attendanceOverview,
  issueLetter,
  listLetters,
  letterNoticeText
};
