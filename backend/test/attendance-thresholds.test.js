const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { normalizeFamilyLeaveSettings } = require('../family-event-leave');
const {
  initializeAttendanceThresholds, normalizeThresholds, getThresholds, saveThresholds, categorizeSubject,
  validateLeave, addApprovedLeave, computeStudentAttendance, thresholdStatus, evaluateThresholds,
  attendanceOverview, issueLetter, listLetters
} = require('../attendance-thresholds');

function makeDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE schedule_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT);
    CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT, year TEXT, parallel TEXT, track TEXT,
      wedding_date TEXT, engagement_date TEXT);
    CREATE TABLE student_notices (id INTEGER PRIMARY KEY AUTOINCREMENT, id_number TEXT, title TEXT, body TEXT,
      notice_date TEXT, visibility TEXT, created_by INTEGER);
    CREATE TABLE attendance_sessions (id INTEGER PRIMARY KEY, lesson_date TEXT, subject TEXT, class_year TEXT, class_parallel TEXT);
    CREATE TABLE attendance_records (session_id INTEGER, id_number TEXT, status TEXT);
  `);
  initializeAttendanceThresholds(db);
  return db;
}

const noFamilyLeave = normalizeFamilyLeaveSettings({});

test('thresholds default, validate and persist', () => {
  const db = makeDb();
  assert.deepEqual(getThresholds(db), { kodesh: 85, track: 80, near_margin: 5 });
  saveThresholds(db, { kodesh: 90, track: 75, near_margin: 3 });
  assert.deepEqual(getThresholds(db), { kodesh: 90, track: 75, near_margin: 3 });
  assert.throws(() => normalizeThresholds({ kodesh: 120 }), /בין 0 ל־100/);
  assert.throws(() => normalizeThresholds({ track: 'x' }), /מסלול/);
});

test('subjects are classified as kodesh, track or prayer', () => {
  assert.equal(categorizeSubject('הלכה', 'גרפיקה'), 'kodesh');
  assert.equal(categorizeSubject('מתמטיקה', 'גרפיקה'), 'kodesh');
  assert.equal(categorizeSubject('גרפיקה מתקדמת', 'גרפיקה'), 'track');
  assert.equal(categorizeSubject('שיעור מסלול', ''), 'track');
  assert.equal(categorizeSubject('תפילת שחרית', ''), 'prayer');
});

test('status: below, near, ok and no data', () => {
  assert.equal(thresholdStatus(79, 80, 5), 'below');
  assert.equal(thresholdStatus(80, 80, 5), 'near');
  assert.equal(thresholdStatus(84, 80, 5), 'near');
  assert.equal(thresholdStatus(85, 80, 5), 'ok');
  assert.equal(thresholdStatus(null, 80, 5), 'no_data');
  const evaluation = evaluateThresholds({ kodesh: { pct: 90 }, track: { pct: 70 } }, { kodesh: 85, track: 80, near_margin: 5 });
  assert.equal(evaluation.status, 'below');
  assert.equal(evaluation.by_category.kodesh.status, 'ok');
});

test('approved leave and wedding leave are not deducted', () => {
  const student = { track: 'גרפיקה', wedding_date: '2027-01-14' };
  const familyLeaveSettings = normalizeFamilyLeaveSettings({ wedding: { enabled: true, days_before: 1, days_after: 1 } });
  const sessions = [
    { lesson_date: '2027-01-10', subject: 'הלכה', status: 'absent' },     // חופשה ידנית
    { lesson_date: '2027-01-11', subject: 'הלכה', status: 'absent' },     // נספרת
    { lesson_date: '2027-01-13', subject: 'גרפיקה', status: 'absent' },   // חתונה
    { lesson_date: '2027-01-12', subject: 'גרפיקה', status: 'present' },
    { lesson_date: '2027-01-12', subject: 'הלכה', status: 'late' }
  ];
  const leaves = [{ from_date: '2027-01-10', to_date: '2027-01-10', reason: 'אבל' }];
  const result = computeStudentAttendance(student, sessions, { familyLeaveSettings, leaves });
  assert.deepEqual(result.categories.kodesh, { total: 2, absent: 1, late: 1, excused: 1, pct: 50 });
  assert.deepEqual(result.categories.track, { total: 1, absent: 0, late: 0, excused: 1, pct: 100 });
  assert.equal(result.overall.pct, 67);
  assert.deepEqual(result.excused_days, [{ date: '2027-01-10', reason: 'אבל' }, { date: '2027-01-13', reason: 'חתונה' }]);
  assert.equal(sessions[0].status, 'excused');
});

test('leave validation', () => {
  assert.deepEqual(validateLeave({ from_date: '2027-02-01', reason: ' מחלה ' }),
    { from_date: '2027-02-01', to_date: '2027-02-01', reason: 'מחלה' });
  assert.throws(() => validateLeave({ from_date: '2027-02-05', to_date: '2027-02-01', reason: 'x' }), /לפני/);
  assert.throws(() => validateLeave({ from_date: '2027-02-31', reason: 'x' }), /תאריך/);
  assert.throws(() => validateLeave({ from_date: '2027-02-01' }), /סיבה/);
});

test('overview lists students over and near the threshold, without graduates', () => {
  const db = makeDb();
  db.prepare("INSERT INTO students VALUES ('1','רחל','ה','1','גרפיקה',NULL,NULL)").run();
  db.prepare("INSERT INTO students VALUES ('2','לאה','ה','1','גרפיקה',NULL,NULL)").run();
  db.prepare("INSERT INTO students VALUES ('3','שרה','ה','1','גרפיקה',NULL,NULL)").run();
  db.prepare("INSERT INTO students VALUES ('9','בוגרת','בוגרות','','',NULL,NULL)").run();
  for (let i = 1; i <= 10; i++) {
    db.prepare("INSERT INTO attendance_sessions VALUES (?, ?, 'הלכה', 'ה', '1')").run(i, `2027-01-${String(i).padStart(2, '0')}`);
  }
  saveThresholds(db, { kodesh: 85, track: 80, near_margin: 10 });
  // רחל חסרה 3 מ־10 (70%), לאה חסרה 1 (90%, קרוב לסף), שרה תמיד נוכחת
  for (const sid of [1, 2, 3]) db.prepare("INSERT INTO attendance_records VALUES (?, '1', 'absent')").run(sid);
  db.prepare("INSERT INTO attendance_records VALUES (4, '2', 'absent')").run();
  addApprovedLeave(db, '1', { from_date: '2027-01-03', reason: 'מחלה' });

  const overview = attendanceOverview(db, { familyLeaveSettings: noFamilyLeave });
  assert.equal(overview.students.length, 3);
  const byId = Object.fromEntries(overview.students.map(s => [s.id_number, s]));
  assert.equal(byId['1'].kodesh.pct, 78); // 2 מתוך 9
  assert.equal(byId['1'].status, 'below');
  assert.equal(byId['2'].status, 'near');
  assert.equal(byId['3'].status, 'ok');
  assert.equal(byId['3'].track_attendance.status, 'no_data');
  assert.equal(overview.summary.below, 1);
  assert.equal(overview.summary.near, 1);
  assert.equal(overview.summary.average_kodesh, Math.round((78 + 90 + 100) / 3));
  assert.equal(overview.lessons.length, 1);
  assert.deepEqual(
    { subject: overview.lessons[0].subject, sessions: overview.lessons[0].sessions, pct: overview.lessons[0].pct, below: overview.lessons[0].below },
    { subject: 'הלכה', sessions: 10, pct: Math.round((1 - 3 / 29) * 100), below: 1 }
  );
});

test('issuing a letter records it and posts a notice on the student board', () => {
  const db = makeDb();
  db.prepare("INSERT INTO students VALUES ('1','רחל','ה','1','',NULL,NULL)").run();
  const attendance = { overall: { pct: 70 }, categories: { kodesh: { pct: 72 }, track: { pct: null } } };
  const letter = issueLetter(db, '1', { letter_type: 'warning', category: 'kodesh' }, {
    today: '2027-01-20', thresholds: { kodesh: 85, track: 80 }, attendance
  });
  assert.equal(letter.attendance_pct, 72);
  assert.equal(letter.required_pct, 85);
  const notice = db.prepare('SELECT * FROM student_notices WHERE id = ?').get(letter.notice_id);
  assert.equal(notice.title, 'נשלח מכתב התרעה');
  assert.equal(notice.visibility, 'all');
  assert.match(notice.body, /72%.*85%/);
  assert.equal(listLetters(db, '1')[0].label, 'מכתב התרעה');

  const silent = issueLetter(db, '1', { letter_type: 'reprimand', notify_student: false }, { today: '2027-01-21', attendance });
  assert.equal(silent.notice_id, null);
  assert.equal(silent.category, 'overall');
  assert.throws(() => issueLetter(db, '1', { letter_type: 'nope' }, { today: '2027-01-21' }), /סוג מכתב/);
  const perLesson = issueLetter(db, '1', { letter_type: 'warning', category: 'subject', subject: 'חומש' }, {
    today: '2027-01-22', thresholds: { kodesh: 85, track: 80 },
    attendance: { ...attendance, subjects: [{ subject: 'חומש', category: 'kodesh', pct: 50 }] }
  });
  assert.deepEqual([perLesson.subject, perLesson.attendance_pct, perLesson.required_pct], ['חומש', 50, 85]);
  assert.match(db.prepare('SELECT body FROM student_notices WHERE id = ?').get(perLesson.notice_id).body, /בשיעור חומש/);

  const overview = attendanceOverview(db, { familyLeaveSettings: noFamilyLeave });
  assert.equal(overview.students[0].letters_count, 3);
  assert.equal(overview.students[0].last_letter.subject, 'חומש');
});

test('a student who is fine overall but below in one lesson is flagged with that lesson', () => {
  const thresholds = { kodesh: 85, track: 80, near_margin: 5 };
  const sessions = [];
  for (let i = 1; i <= 10; i++) sessions.push({ lesson_date: `2027-02-${String(i).padStart(2, '0')}`, subject: 'הלכה', status: 'present' });
  for (let i = 1; i <= 4; i++) sessions.push({ lesson_date: `2027-02-${String(i).padStart(2, '0')}`, subject: 'חומש', status: i <= 2 ? 'absent' : 'present' });
  const computed = computeStudentAttendance({ track: '' }, sessions, { familyLeaveSettings: noFamilyLeave });
  assert.equal(computed.categories.kodesh.pct, 86);
  const evaluation = evaluateThresholds(computed.categories, thresholds, computed.subjects);
  assert.equal(evaluation.by_category.kodesh.status, 'near');
  assert.equal(evaluation.status, 'below');
  assert.deepEqual(evaluation.subjects_below.map(s => [s.subject, s.pct, s.required_pct]), [['חומש', 50, 85]]);
});
