const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { buildDayBoard } = require('../schedule-print');

const WEEK = '2026-09-06'; // Sunday
const MONDAY = '2026-09-07';

function setup() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE teachers (id INTEGER PRIMARY KEY, name TEXT, email TEXT, subject TEXT);
    CREATE TABLE tracks (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE rooms (number TEXT PRIMARY KEY, name TEXT, floor REAL);
    CREATE TABLE schedule_slots (id INTEGER PRIMARY KEY, teacher_id INTEGER, class_year TEXT, class_parallel TEXT,
      day_of_week INTEGER, start_time TEXT, end_time TEXT, subject TEXT, week_start TEXT);
    CREATE TABLE track_schedule_slots (id INTEGER PRIMARY KEY, track_id INTEGER, study_year TEXT, teacher_id INTEGER,
      day_of_week INTEGER, period_name TEXT, start_time TEXT, end_time TEXT, subject TEXT, room_number TEXT);
    CREATE TABLE room_manual_bookings (id INTEGER PRIMARY KEY, room_number TEXT, title TEXT, start_date TEXT,
      day_of_week INTEGER, start_time TEXT, end_time TEXT);
    CREATE TABLE lesson_periods (id INTEGER PRIMARY KEY, name TEXT, start_time TEXT, end_time TEXT, is_break INTEGER);
    CREATE TABLE calendar_events (id INTEGER PRIMARY KEY, title TEXT, event_date TEXT, category TEXT, all_day INTEGER,
      start_time TEXT, end_time TEXT, class_scope TEXT, class_year TEXT, class_parallel TEXT,
      is_school_holiday INTEGER DEFAULT 0, source_sheet TEXT);

    INSERT INTO teachers VALUES (1, 'כהן רחל', 'r@school.test', ''), (2, 'המלין שרה', '', '');
    INSERT INTO tracks VALUES (1, 'אדריכלות');
    INSERT INTO lesson_periods (name, start_time, end_time, is_break) VALUES
      ('שיעור 1', '08:00', '08:45', 0), ('הפסקה', '08:45', '09:00', 1);

    INSERT INTO schedule_slots VALUES (1, 1, 'ה', '1', 1, '08:00', '08:45', 'חומש', '${WEEK}');
    INSERT INTO schedule_slots VALUES (2, 1, 'ה', '2', 1, '10:00', '10:45', 'נביא', '${WEEK}');
    INSERT INTO schedule_slots VALUES (3, 1, 'ה', '1', 2, '08:00', '08:45', 'יום אחר', '${WEEK}');
    INSERT INTO track_schedule_slots VALUES (1, 1, 'ב', 2, 1, 'שיעור 1', '08:00', '08:45', 'בניה', '201');
    INSERT INTO room_manual_bookings VALUES (1, '201', 'ישיבת צוות', '2026-09-01', 1, '12:00', '13:00');
  `);
  return db;
}

test('day board: only that day, all kinds, no teacher emails', () => {
  const db = setup();
  try {
    const board = buildDayBoard(db, MONDAY, { classLabel: (y, p) => `${y}${p}` });
    assert.equal(board.day_of_week, 1);
    assert.equal(board.day_name, 'שני');
    assert.equal(board.week_start, WEEK);
    assert.equal(board.holiday, null);
    assert.deepEqual(board.lessons.map(l => l.key).sort(), ['class-1', 'class-2', 'manual-1', 'track-1']);
    const track = board.lessons.find(l => l.key === 'track-1');
    assert.equal(track.track_name, 'אדריכלות');
    assert.equal(track.study_year, 'ב');
    assert.equal(track.teacher_name, 'המלין שרה');
    assert.ok(board.lessons.every(l => !('teacher_email' in l) && l.cancelled === false));
    assert.equal(board.periods.length, 2); // breaks included for the time axis
  } finally { db.close(); }
});

test('day board: a manual calendar event cancels only the affected class lessons', () => {
  const db = setup();
  try {
    db.exec(`INSERT INTO calendar_events (title, event_date, category, all_day, start_time, end_time, class_scope, class_year, class_parallel, source_sheet)
      VALUES ('טיול', '${MONDAY}', 'טיול', 0, '09:30', '11:00', 'class', 'ה', '2', 'ידני')`);
    const board = buildDayBoard(db, MONDAY);
    const byKey = Object.fromEntries(board.lessons.map(l => [l.key, l]));
    assert.equal(byKey['class-1'].cancelled, false);
    assert.equal(byKey['class-2'].cancelled, true);
    assert.equal(byKey['track-1'].cancelled, false);
    assert.deepEqual(board.events.map(e => e.title), ['טיול']);
  } finally { db.close(); }
});

test('day board: a school holiday cancels lessons and is reported', () => {
  const db = setup();
  try {
    db.exec(`INSERT INTO calendar_events (title, event_date, all_day, class_scope, is_school_holiday)
      VALUES ('חול המועד', '${MONDAY}', 1, 'all', 1)`);
    const board = buildDayBoard(db, MONDAY);
    assert.equal(board.holiday, 'חול המועד');
    assert.deepEqual(board.events, []);
    assert.ok(board.lessons.filter(l => l.kind !== 'manual').every(l => l.cancelled));
  } finally { db.close(); }
});

test('day board: Shabbat has nothing', () => {
  const db = setup();
  try {
    const board = buildDayBoard(db, '2026-09-12');
    assert.equal(board.day_of_week, 6);
    assert.deepEqual(board.lessons, []);
  } finally { db.close(); }
});
