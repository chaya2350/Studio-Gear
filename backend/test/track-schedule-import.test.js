const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx');
const Database = require('better-sqlite3');
const { initializeRoomMap } = require('../room-map');
const { initializeRoomBookings } = require('../room-bookings');
const { initializeTrackSchedule } = require('../track-schedule');
const { parseTrackScheduleWorkbook, importTrackSchedule } = require('../track-schedule-import');

const HEADER = ['אדריכלות', 'גרפיקה', '', 'ח"מ'];

function workbook(rows) {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'שנה א');
  return XLSX.write(book, { type: 'buffer', bookType: 'xlsx' });
}

const SAMPLE = [
  ['בס"ד'],
  ['מערכת התמחויות שנה א\' / תשפ"ז'],
  ['יום ראשון'],
  HEADER,
  ['לימודי הוראה עד 12:20'],
  ['9:00-15:30', '12:45-16:00', '', ''],
  ['תכנון ותולדות', 'עיצוב', '', ''],
  ['גב\' מלכא', 'גב\' כהן', '', ''],
  ['ה/2 - 209', 'מחשבים - 406', '', ''],
  ['', '16:15-19:15', '', '17:00'],
  ['', 'תירגול', '', ''],
  ['', 'גב\' דזילובסקי', '', 'גב\' קראם'],
  ['', 'מחשבים-406', '', ''],
  [],
  ['יום שישי'],
  HEADER,
  ['8:30-11:45']
];

function setup() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE tracks (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL, merged_into INTEGER);
    CREATE TABLE teachers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, subject TEXT,
      specialization TEXT, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE users (id INTEGER PRIMARY KEY);
    CREATE TABLE lesson_periods (id INTEGER PRIMARY KEY, name TEXT, start_time TEXT, end_time TEXT, is_break INTEGER);
    CREATE TABLE schedule_slots (id INTEGER PRIMARY KEY, week_start TEXT, day_of_week INTEGER,
      start_time TEXT, end_time TEXT, subject TEXT, class_year TEXT, class_parallel TEXT,
      teacher_id INTEGER, series_id TEXT);
    CREATE TABLE calendar_events (event_date TEXT, source_sheet TEXT, class_scope TEXT,
      all_day INTEGER, start_time TEXT, end_time TEXT, class_year TEXT, class_parallel TEXT);
    INSERT INTO tracks (name) VALUES ('אדריכלות');
    INSERT INTO teachers (name, specialization) VALUES ('כהן שרה', 'גרפיקה');
  `);
  initializeRoomMap(db);
  initializeRoomBookings(db);
  initializeTrackSchedule(db);
  return db;
}

test('parses lessons per track and day, skipping Friday; a lone start time lasts 60 minutes', () => {
  const parsed = parseTrackScheduleWorkbook(workbook(SAMPLE));
  assert.equal(parsed.sheets[0].studyYear, 'ה');
  const lessons = parsed.sheets[0].lessons;
  assert.deepEqual(lessons.map(l => [l.trackName, l.day, l.start, l.end, l.teacherName, l.subject]), [
    ['אדריכלות', 0, '09:00', '15:30', 'מלכא', 'תכנון ותולדות'],
    ['גרפיקה', 0, '12:45', '16:00', 'כהן', 'עיצוב'],
    ['גרפיקה', 0, '16:15', '19:15', 'דזילובסקי', 'תירגול'],
    ['ח"מ', 0, '17:00', '18:00', 'קראם', null]
  ]);
  assert.equal(parsed.warnings.filter(w => w.includes('שישי')).length, 1);
});

test('never creates tracks or teachers: unresolved names need a mapping, and can be skipped', () => {
  const db = setup();
  db.prepare("INSERT INTO tracks (name) VALUES ('גרפיקה'), ('חינוך מיוחד')").run();
  db.prepare("UPDATE rooms SET usable = 1 WHERE number = '406'").run();
  const parsed = parseTrackScheduleWorkbook(workbook(SAMPLE));

  const first = importTrackSchedule(db, parsed);
  assert.equal(first.applied, false);
  assert.deepEqual(first.unresolved_tracks, []);
  assert.deepEqual(first.unresolved_teachers.sort(), ['דזילובסקי', 'מלכא', 'קראם']);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM track_schedule_slots').get().c, 0);

  const teachers = Object.fromEntries(['מלכא', 'דזילובסקי', 'קראם'].map(name => [
    name, Number(db.prepare('INSERT INTO teachers (name) VALUES (?)').run(`${name} פלונית`).lastInsertRowid)
  ]));
  const summary = importTrackSchedule(db, parsed, { teacherMap: { ...teachers, קראם: null } });
  assert.equal(summary.applied, true);
  assert.equal(summary.lessons, 3);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM teachers').get().c, 4);
  const graphic = db.prepare("SELECT s.room_number, t.name FROM track_schedule_slots s JOIN teachers t ON t.id = s.teacher_id WHERE s.start_time = '12:45'").get();
  assert.deepEqual({ ...graphic }, { room_number: '406', name: 'כהן שרה' });

  const again = importTrackSchedule(db, parsed, { teacherMap: { ...teachers, קראם: null } });
  assert.equal(again.removed, 3);
});

test('an unrecognized track must be mapped to an existing track', () => {
  const db = setup();
  const parsed = parseTrackScheduleWorkbook(workbook(SAMPLE));
  const first = importTrackSchedule(db, parsed, { dryRun: true });
  assert.deepEqual(first.unresolved_tracks.sort(), ['גרפיקה', 'ח"מ']);

  const trackId = db.prepare("SELECT id FROM tracks WHERE name = 'אדריכלות'").get().id;
  const result = importTrackSchedule(db, parsed, {
    dryRun: true, trackMap: { 'גרפיקה': trackId, 'ח"מ': null }
  });
  assert.deepEqual(result.unresolved_tracks, []);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tracks').get().c, 1);
});

test('a teacher can be created from the file name with the track as specialization', () => {
  const db = setup();
  db.prepare("INSERT INTO tracks (name) VALUES ('גרפיקה'), ('חינוך מיוחד')").run();
  const parsed = parseTrackScheduleWorkbook(workbook(SAMPLE));
  const mapping = { teacherMap: { מלכא: 'new', דזילובסקי: 'new', קראם: 'new' } };

  const preview = importTrackSchedule(db, parsed, { ...mapping, dryRun: true });
  assert.deepEqual(preview.teachers_created.sort(),   ['דזילובסקי', 'מלכא', 'קראם']);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM teachers').get().c, 1);

  const summary = importTrackSchedule(db, parsed, mapping);
  assert.equal(summary.applied, true);
  assert.deepEqual({ ...db.prepare("SELECT name, specialization FROM teachers WHERE name = 'קראם'").get() },
    { name: 'קראם', specialization: 'חינוך מיוחד' });
});
