// ימי חופשה מאושרים שהמזכירה מוסיפה ידנית לתלמידה (יום אחד או טווח ימים, עם סיבה).
// היעדרות בימים אלה אינה נספרת באחוזי הנוכחות — בדיוק כמו חופשת חתונה ואירוסין.

const MAX_RANGE_DAYS = 60;

function initializeApprovedLeave(db) {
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
  `);
}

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
  if (daysBetween(from, to) >= MAX_RANGE_DAYS) throw new Error(`אפשר לאשר עד ${MAX_RANGE_DAYS} ימים ברצף`);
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

function allApprovedLeaveByStudent(db) {
  const byStudent = new Map();
  for (const l of db.prepare('SELECT id_number, from_date, to_date, reason FROM attendance_approved_leave').all()) {
    if (!byStudent.has(l.id_number)) byStudent.set(l.id_number, []);
    byStudent.get(l.id_number).push(l);
  }
  return byStudent;
}

function addApprovedLeave(db, idNumber, input, createdBy = null) {
  const leave = validateLeave(input);
  const result = db.prepare(`
    INSERT INTO attendance_approved_leave (id_number, from_date, to_date, reason, created_by)
    VALUES (?, ?, ?, ?, ?)
  `).run(idNumber, leave.from_date, leave.to_date, leave.reason, createdBy);
  return { id: Number(result.lastInsertRowid), id_number: idNumber, ...leave };
}

/**
 * מוסיף ל־excused (Map של תאריך -> סיבה) את תאריכי ההיעדרות שבתוך חופשה מאושרת.
 * תאריך שכבר אושר (חתונה וכו') נשאר עם הסיבה המקורית.
 */
function addLeaveExcuses(excused, leaves, absenceDates) {
  for (const date of absenceDates) {
    if (excused.has(date)) continue;
    const leave = (leaves || []).find(l => date >= l.from_date && date <= l.to_date);
    if (leave) excused.set(date, leave.reason);
  }
  return excused;
}

module.exports = {
  initializeApprovedLeave,
  validateLeave,
  listApprovedLeave,
  allApprovedLeaveByStudent,
  addApprovedLeave,
  addLeaveExcuses
};
