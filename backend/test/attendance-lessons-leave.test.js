const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { initializeApprovedLeave, validateLeave, addApprovedLeave, addLeaveExcuses } = require('../attendance-approved-leave');
const report = require('../attendance-report');

function makeDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE schedule_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT);
    CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT, year TEXT, parallel TEXT, class_name TEXT, track TEXT,
      wedding_date TEXT, engagement_date TEXT);
    CREATE TABLE student_notices (id INTEGER PRIMARY KEY AUTOINCREMENT, id_number TEXT, title TEXT, body TEXT,
      notice_date TEXT, visibility TEXT, created_by INTEGER);
    CREATE TABLE student_family_event_dates (id_number TEXT, event_id TEXT, event_date TEXT);
    CREATE TABLE attendance_sessions (id INTEGER PRIMARY KEY, lesson_date TEXT, subject TEXT, class_year TEXT, class_parallel TEXT);
    CREATE TABLE attendance_records (session_id INTEGER, id_number TEXT, status TEXT);
  `);
  initializeApprovedLeave(db);
  report.ensureLettersTable(db);
  report.saveAttendanceThresholds(db, { kodesh_min_pct: 85, track_min_pct: 80, warning_margin_pct: 5 });
  return db;
}

// 10 שיעורי הלכה ו־4 שיעורי חומש לכיתה ה1
function seedLessons(db) {
  let id = 1;
  for (let d = 1; d <= 10; d++) {
    db.prepare("INSERT INTO attendance_sessions VALUES (?, ?, 'הלכה', 'ה', '1')").run(id++, `2027-02-${String(d).padStart(2, '0')}`);
  }
  for (let d = 1; d <= 4; d++) {
    db.prepare("INSERT INTO attendance_sessions VALUES (?, ?, 'חומש', 'ה', '1')").run(id++, `2027-02-${String(d).padStart(2, '0')}`);
  }
}

test('leave validation', () => {
  assert.deepEqual(validateLeave({ from_date: '2027-02-01', reason: ' מחלה ' }),
    { from_date: '2027-02-01', to_date: '2027-02-01', reason: 'מחלה' });
  assert.throws(() => validateLeave({ from_date: '2027-02-05', to_date: '2027-02-01', reason: 'x' }), /לפני/);
  assert.throws(() => validateLeave({ from_date: '2027-02-31', reason: 'x' }), /תאריך/);
  assert.throws(() => validateLeave({ from_date: '2027-02-01' }), /סיבה/);
});

test('approved leave excuses absences but keeps an existing reason', () => {
  const excused = new Map([['2027-02-02', 'חתונה']]);
  addLeaveExcuses(excused, [{ from_date: '2027-02-01', to_date: '2027-02-03', reason: 'אבל' }], ['2027-02-01', '2027-02-02', '2027-02-05']);
  assert.deepEqual([...excused].sort(), [['2027-02-01', 'אבל'], ['2027-02-02', 'חתונה']]);
});

test('a student fine overall but below in one lesson is flagged with that lesson', () => {
  const db = makeDb();
  db.prepare("INSERT INTO students (id_number, name, year, parallel, track) VALUES ('1','רחל','ה','1','')").run();
  seedLessons(db);
  db.prepare("INSERT INTO attendance_records VALUES (11, '1', 'absent'), (12, '1', 'absent')").run(); // חומש 50%
  const result = report.buildAttendanceReport(db);
  const row = result.students[0];
  // חומש אינו מסווג (כמו בגיליון הציונים), ולכן הקודש תקין — אבל השיעור עצמו נבדק מול סף הקודש
  assert.equal(row.categories['קודש'].pct, 100);
  assert.equal(row.categories['קודש'].status, 'ok');
  assert.deepEqual(row.subjects_exceeded.map(s => [s.subject, s.pct, s.min_pct]), [['חומש', 50, 85]]);
  const lesson = result.lessons.find(l => l.subject === 'חומש');
  assert.deepEqual([lesson.pct, lesson.exceeded, lesson.students], [50, 1, 1]);
});

test('approved leave raises the attendance in the report', () => {
  const db = makeDb();
  db.prepare("INSERT INTO students (id_number, name, year, parallel, track) VALUES ('1','רחל','ה','1','')").run();
  seedLessons(db);
  db.prepare("INSERT INTO attendance_records VALUES (1, '1', 'absent'), (2, '1', 'absent'), (3, '1', 'absent')").run();
  assert.equal(report.buildAttendanceReport(db).students[0].subjects_exceeded[0].pct, 70);
  addApprovedLeave(db, '1', { from_date: '2027-02-01', to_date: '2027-02-02', reason: 'שבע ברכות' });
  const row = report.buildAttendanceReport(db).students[0];
  assert.equal(row.subjects_exceeded.length, 0);
  assert.deepEqual(row.subjects_near.map(s => [s.subject, s.pct, s.excused]), [['הלכה', 88, 2]]);
});

test('a letter about one lesson is saved and posted on the student board', () => {
  const db = makeDb();
  db.prepare("INSERT INTO students (id_number, name, year, parallel, track) VALUES ('1','רחל','ה','1','')").run();
  seedLessons(db);
  db.prepare("INSERT INTO attendance_records VALUES (11, '1', 'absent'), (12, '1', 'absent')").run();
  const letter = report.issueAttendanceLetter(db, { id_number: '1', letter_type: 'warning', category: 'שיעור', subject: 'חומש' },
    'מזכירה', { issuedById: null, today: '2027-02-20' });
  assert.deepEqual([letter.subject, letter.pct_at_issue], ['חומש', 50]);
  const notice = db.prepare('SELECT * FROM student_notices').get();
  assert.equal(notice.title, 'נשלח מכתב התרעה');
  assert.equal(notice.visibility, 'all');
  assert.equal(notice.notice_date, '2027-02-20');
  assert.match(notice.body, /בשיעור חומש.*50%.*85%/);

  report.issueAttendanceLetter(db, { id_number: '1', letter_type: 'reprimand', category: 'קודש', notify_student: false }, 'מזכירה');
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM student_notices').get().c, 1);
  assert.throws(() => report.issueAttendanceLetter(db, { id_number: '1', letter_type: 'warning', category: 'שיעור', subject: 'אין' }, 'x'), /השיעור לא נמצא/);
});
