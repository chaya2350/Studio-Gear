const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
  weekStartOf, isValidDate, collectWeekLessons, buildPrintData, buildTeacherEmail, smtpConfigFromEnv, emailTeacherSchedules,
} = require('../schedule-print');

const WEEK = '2026-09-06'; // Sunday

function setup() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE teachers (id INTEGER PRIMARY KEY, name TEXT, email TEXT, subject TEXT);
    CREATE TABLE tracks (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE rooms (number TEXT PRIMARY KEY, name TEXT, floor REAL);
    CREATE TABLE schedule_slots (id INTEGER PRIMARY KEY, teacher_id INTEGER, class_year TEXT, class_parallel TEXT,
      day_of_week INTEGER, start_time TEXT, end_time TEXT, subject TEXT, week_start TEXT);
    CREATE TABLE room_lesson_bookings (slot_id INTEGER PRIMARY KEY, room_number TEXT);
    CREATE TABLE schedule_room_defaults (kind TEXT, class_year TEXT DEFAULT '', class_parallel TEXT DEFAULT '',
      track_id INTEGER DEFAULT 0, study_year TEXT DEFAULT '', room_number TEXT);
    CREATE TABLE track_schedule_slots (id INTEGER PRIMARY KEY, track_id INTEGER, study_year TEXT, teacher_id INTEGER,
      day_of_week INTEGER, period_name TEXT, start_time TEXT, end_time TEXT, subject TEXT, room_number TEXT);
    CREATE TABLE room_manual_bookings (id INTEGER PRIMARY KEY, room_number TEXT, title TEXT, start_date TEXT,
      day_of_week INTEGER, start_time TEXT, end_time TEXT);
    CREATE TABLE lesson_periods (id INTEGER PRIMARY KEY, name TEXT, start_time TEXT, end_time TEXT, is_break INTEGER);

    INSERT INTO teachers VALUES (1, 'כהן רחל', 'rachel@school.test', 'תנ"ך'), (2, 'לוי לאה', '', 'חשבון'),
      (3, 'גולד חנה', 'chana@school.test', 'אנגלית'), (4, 'ללא שיעורים', 'none@school.test', '');
    INSERT INTO tracks VALUES (1, 'אדריכלות');
    INSERT INTO rooms VALUES ('101', 'כיתת מחשבים', 1), ('102', '', 1), ('201', 'אולם', 2);
    INSERT INTO lesson_periods (name, start_time, end_time, is_break) VALUES
      ('שיעור 1', '08:00', '08:45', 0), ('הפסקה', '08:45', '09:00', 1), ('שיעור 2', '09:00', '09:45', 0);

    -- class lessons this week: one booked, one using the class default room, one with no room
    INSERT INTO schedule_slots VALUES (1, 1, 'יג', '1', 0, '08:00', '08:45', 'תנ"ך', '${WEEK}');
    INSERT INTO schedule_slots VALUES (2, 2, 'יג', '1', 1, '09:00', '09:45', 'חשבון', '${WEEK}');
    INSERT INTO schedule_slots VALUES (3, 2, 'יד', '2', 2, '08:00', '08:45', 'חשבון', '${WEEK}');
    -- a lesson in another week must not appear
    INSERT INTO schedule_slots VALUES (4, 1, 'יג', '1', 0, '10:00', '10:45', 'אחר', '2026-09-13');
    INSERT INTO room_lesson_bookings VALUES (1, '101');
    INSERT INTO schedule_room_defaults (kind, class_year, class_parallel, room_number) VALUES ('class', 'יג', '1', '102');

    -- weekly track lesson
    INSERT INTO track_schedule_slots VALUES (1, 1, 'ה', 3, 0, 'שיעור 2', '09:00', '09:45', 'תכנון', '201');
    -- manual room bookings: one started before, one starts after this week
    INSERT INTO room_manual_bookings VALUES (1, '201', 'ישיבת צוות', '2026-09-01', 3, '12:00', '13:00');
    INSERT INTO room_manual_bookings VALUES (2, '201', 'עתידי', '2026-10-01', 3, '12:00', '13:00');
  `);
  return db;
}

test('week start is the Sunday of the given date; date validation', () => {
  assert.equal(weekStartOf('2026-09-06'), '2026-09-06');
  assert.equal(weekStartOf('2026-09-10'), '2026-09-06');
  assert.equal(weekStartOf('2026-09-12'), '2026-09-06'); // Saturday
  assert.equal(weekStartOf('2027-01-01'), '2026-12-27'); // across year
  assert.equal(isValidDate('2026-02-30'), false);
  assert.equal(isValidDate('2026-9-6'), false);
  assert.equal(isValidDate(42), false);
  assert.equal(isValidDate('2026-09-06'), true);
});

test('lessons of the week: class rooms from booking, then class default; tracks and manual bookings', () => {
  const db = setup();
  try {
    const lessons = collectWeekLessons(db, WEEK);
    const byKey = Object.fromEntries(lessons.map(l => [l.key, l]));
    assert.deepEqual(Object.keys(byKey).sort(), ['class-1', 'class-2', 'class-3', 'manual-1', 'track-1']);
    assert.equal(byKey['class-1'].room_number, '101');   // booked
    assert.equal(byKey['class-2'].room_number, '102');   // class default from the room map
    assert.equal(byKey['class-3'].room_number, null);    // nothing
    assert.equal(byKey['class-1'].group, 'יג1');
    assert.equal(byKey['track-1'].group, 'אדריכלות · שנה ה׳');
    assert.equal(byKey['track-1'].room_number, '201');
    assert.equal(byKey['manual-1'].group, 'ישיבת צוות');
    // sorted by day then time
    assert.deepEqual(lessons.map(l => `${l.day_of_week} ${l.start_time}`),
      ['0 08:00', '0 09:00', '1 09:00', '2 08:00', '3 12:00']);
  } finally { db.close(); }
});

test('print data: days, rooms, periods without breaks, only teachers who teach, no emails inside lessons', () => {
  const db = setup();
  try {
    const data = buildPrintData(db, WEEK, { classLabel: (y, p) => `${y}${p}` });
    assert.equal(data.week_start, WEEK);
    assert.equal(data.week_end, '2026-09-10');
    assert.deepEqual(data.days.map(d => d.name), ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי']);
    assert.equal(data.days[4].date, '2026-09-10');
    assert.deepEqual(data.periods.map(p => p.name), ['שיעור 1', 'שיעור 2']);
    assert.deepEqual(data.teachers.map(t => t.name), ['גולד חנה', 'כהן רחל', 'לוי לאה']);
    assert.ok(data.lessons.every(l => !('teacher_email' in l)));
    assert.deepEqual(data.rooms.map(r => r.number), ['201', '101', '102']);
  } finally { db.close(); }
});

test('works on a database without the optional tables', () => {
  const db = new Database(':memory:');
  try {
    db.exec(`CREATE TABLE teachers (id INTEGER PRIMARY KEY, name TEXT, email TEXT, subject TEXT);
      CREATE TABLE schedule_slots (id INTEGER PRIMARY KEY, teacher_id INTEGER, class_year TEXT, class_parallel TEXT,
        day_of_week INTEGER, start_time TEXT, end_time TEXT, subject TEXT, week_start TEXT);
      INSERT INTO teachers VALUES (1, 'כהן רחל', '', '');
      INSERT INTO schedule_slots VALUES (1, 1, 'יג', '1', 0, '08:00', NULL, '', '${WEEK}');`);
    const data = buildPrintData(db, WEEK);
    assert.equal(data.lessons.length, 1);
    assert.equal(data.lessons[0].room_number, null);
    assert.equal(data.lessons[0].end_time, '');
    assert.deepEqual(data.rooms, []);
  } finally { db.close(); }
});

test('teacher email: only her lessons, grouped by day, rooms named, HTML escaped', () => {
  const db = setup();
  try {
    const data = buildPrintData(db, WEEK);
    const rachel = data.teachers.find(t => t.id === 1);
    const msg = buildTeacherEmail(rachel, data.lessons, WEEK, { 101: 'כיתת מחשבים' });
    assert.equal(msg.lessonCount, 1);
    assert.equal(msg.subject, 'המערכת השבועית שלך – שבוע 06/09/2026');
    assert.match(msg.text, /שלום כהן רחל/);
    assert.match(msg.text, /יום ראשון:\n {2}08:00–08:45 {2}יג1 · תנ"ך · חדר 101 \(כיתת מחשבים\)/);
    assert.ok(!msg.text.includes('חשבון'), 'other teachers\' lessons excluded');
    assert.match(msg.html, /dir="rtl"/);
    assert.match(msg.html, /תנ&quot;ך/);   // escaped
    // lesson without a room
    const leah = data.teachers.find(t => t.id === 2);
    assert.match(buildTeacherEmail(leah, data.lessons, WEEK).text, /חדר לא שובץ/);
  } finally { db.close(); }
});

test('HTML injection in names/subjects is escaped', () => {
  const msg = buildTeacherEmail({ id: 9, name: '<script>x</script>' },
    [{ teacher_id: 9, kind: 'class', group: '<b>', subject: '"><img>', day_of_week: 0, start_time: '08:00', end_time: '09:00', room_number: null }], WEEK);
  assert.ok(!msg.html.includes('<script>'));
  assert.ok(!msg.html.includes('<img>'));
  assert.ok(!msg.html.includes('<b>'));
});

test('SMTP config from environment', () => {
  assert.equal(smtpConfigFromEnv({}), null);
  assert.equal(smtpConfigFromEnv({ SMTP_HOST: 'smtp.x' }), null); // no sender
  assert.deepEqual(smtpConfigFromEnv({ SMTP_HOST: 'smtp.x', SMTP_USER: 'a@x', SMTP_PASS: 'p' }),
    { host: 'smtp.x', port: 587, secure: false, auth: { user: 'a@x', pass: 'p' }, from: 'a@x' });
  assert.equal(smtpConfigFromEnv({ SMTP_HOST: 'smtp.x', SMTP_FROM: 'a@x', SMTP_PORT: '465' }).secure, true);
  assert.equal(smtpConfigFromEnv({ SMTP_HOST: 'smtp.x', SMTP_FROM: 'a@x', SMTP_SECURE: 'false', SMTP_PORT: '465' }).secure, false);
});

test('emailing: sends to teachers with lessons and email, reports skipped and failed', async () => {
  const db = setup();
  try {
    const sent = [];
    const transport = {
      async sendMail(msg) {
        if (msg.to === 'chana@school.test') throw new Error('mailbox unavailable');
        sent.push(msg);
      },
    };
    const result = await emailTeacherSchedules({ db, weekStart: WEEK, transport, from: 'office@school.test' });
    assert.deepEqual(result.sent.map(r => r.name), ['כהן רחל']);
    assert.deepEqual(result.skipped.map(r => [r.name, r.reason]), [['לוי לאה', 'אין כתובת מייל תקינה']]);
    assert.deepEqual(result.failed.map(r => [r.name, r.reason]), [['גולד חנה', 'mailbox unavailable']]);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].from, 'office@school.test');
    assert.equal(sent[0].to, 'rachel@school.test');
    // a teacher with no lessons this week is not in the list at all (not emailed)
    assert.ok(![...result.sent, ...result.skipped, ...result.failed].some(r => r.name === 'ללא שיעורים'));
  } finally { db.close(); }
});

test('emailing only selected teachers', async () => {
  const db = setup();
  try {
    const sent = [];
    const result = await emailTeacherSchedules({ db, weekStart: WEEK, teacherIds: [1], transport: { sendMail: async m => sent.push(m) }, from: 'x@y.z' });
    assert.deepEqual(result.sent.map(r => r.id), [1]);
    assert.equal(result.skipped.length + result.failed.length, 0);
  } finally { db.close(); }
});
