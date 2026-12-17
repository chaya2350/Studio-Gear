'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { createExamGrades, parseGradeInput, buildGradeNotice } = require('../exam-grades');
const { initializePermissionSchema, getApiPermission } = require('../permissions');

function setup() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE students (id INTEGER PRIMARY KEY, id_number TEXT UNIQUE, name TEXT);
    CREATE TABLE exams (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE exam_codes (code TEXT PRIMARY KEY, exam_id INTEGER NOT NULL, id_number TEXT NOT NULL, UNIQUE (exam_id, id_number));
    CREATE TABLE exam_grades (code TEXT PRIMARY KEY, grade REAL NOT NULL, graded_by INTEGER, graded_at TEXT NOT NULL DEFAULT (datetime('now')));
    INSERT INTO students (id_number, name) VALUES ('111', 'כהן שרה'), ('222', 'לוי רבקה'), ('333', 'מזרחי רחל');
    CREATE TABLE student_notices (id INTEGER PRIMARY KEY AUTOINCREMENT, id_number TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
      notice_date TEXT NOT NULL, visibility TEXT NOT NULL, created_by INTEGER);
    INSERT INTO exams (id, name) VALUES (1, 'מבחן ישן בלי ברקוד');
    INSERT INTO exam_codes VALUES ('EX1-111', 1, '111');
  `);
  return { db, grades: createExamGrades(db, { today: () => '2026-12-17' }) };
}

const gradeOf = (db, idNumber) => db.prepare(
  'SELECT g.grade FROM exam_codes c LEFT JOIN exam_grades g ON g.code = c.code WHERE c.exam_id = 1 AND c.id_number = ?'
).get(idNumber)?.grade;

test('parseGradeInput: empty clears, numbers 0-100 only', () => {
  assert.deepEqual(parseGradeInput(''), { clear: true });
  assert.deepEqual(parseGradeInput(null), { clear: true });
  assert.deepEqual(parseGradeInput(' 87 '), { grade: 87 });
  assert.deepEqual(parseGradeInput(0), { grade: 0 });
  assert.ok(parseGradeInput('101').error);
  assert.ok(parseGradeInput('abc').error);
});

test('bulk entry saves grades and creates codes for students without a barcode', () => {
  const { db, grades } = setup();
  const result = grades.saveExamGrades(1, [
    { id_number: '111', grade: 90 },
    { id_number: '222', grade: '75.5' },
    { id_number: '333', grade: '' },
  ], 7);
  assert.equal(result.saved, 2);
  assert.equal(result.cleared, 0);
  assert.equal(gradeOf(db, '111'), 90);
  assert.equal(gradeOf(db, '222'), 75.5);
  assert.equal(db.prepare("SELECT code FROM exam_codes WHERE id_number = '222'").get().code, 'EX1-222');
  // מי שלא קיבלה ציון לא נוספת כנבחנת
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM exam_codes WHERE id_number = '333'").get().c, 0);
  db.close();
});

test('bulk entry updates and clears existing grades', () => {
  const { db, grades } = setup();
  grades.saveExamGrades(1, [{ id_number: '111', grade: 60 }, { id_number: '222', grade: 70 }], 1);
  const result = grades.saveExamGrades(1, [{ id_number: '111', grade: 95 }, { id_number: '222', grade: null }], 1);
  assert.equal(result.saved, 1);
  assert.equal(result.cleared, 1);
  assert.equal(gradeOf(db, '111'), 95);
  assert.equal(gradeOf(db, '222'), null);
  db.close();
});

test('bulk entry is all-or-nothing when a grade is invalid', () => {
  const { db, grades } = setup();
  assert.throws(() => grades.saveExamGrades(1, [
    { id_number: '111', grade: 80 },
    { id_number: '222', grade: 120 },
  ], 1), error => error.status === 400 && error.invalid.length === 1 && error.invalid[0].id_number === '222');
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM exam_grades').get().c, 0);
  assert.throws(() => grades.saveExamGrades(99, [{ id_number: '111', grade: 80 }], 1), error => error.status === 404);
  db.close();
});

test('student card can add a grade to an exam she was not listed for', () => {
  const { db, grades } = setup();
  const result = grades.saveStudentGrade(1, '333', '88', 1);
  assert.equal(result.grade, 88);
  assert.equal(gradeOf(db, '333'), 88);
  assert.equal(grades.saveStudentGrade(1, '333', '', 1).grade, null);
  assert.throws(() => grades.saveStudentGrade(1, '999', '50', 1), error => error.status === 404);
  db.close();
});

test('updating grades needs the separate "grades" permission, on by default only for admin and secretary', () => {
  const db = new Database(':memory:');
  initializePermissionSchema(db);
  const enabled = role => db.prepare(
    "SELECT enabled FROM role_permissions WHERE role_key = ? AND permission_key = 'grades' AND action = 'view'"
  ).get(role).enabled;
  assert.equal(enabled('admin'), 1);
  assert.equal(enabled('secretary'), 1);
  assert.equal(enabled('laborant'), 0);
  db.close();

  const gradeWrite = { feature: 'grades', action: 'view' };
  assert.deepEqual(getApiPermission('/exams/4/grades', 'PUT'), gradeWrite);
  assert.deepEqual(getApiPermission('/exam-codes/EX4-123/grade', 'PUT'), gradeWrite);
  assert.deepEqual(getApiPermission('/students/123/exams/4/grade', 'PUT'), gradeWrite);
  // צפייה בציונים נשארת לפי הרשאת "מבחנים וציונים"
  assert.deepEqual(getApiPermission('/students/123/exams', 'GET'), { feature: 'exams', action: 'view' });
  assert.deepEqual(getApiPermission('/exams/4', 'GET'), { feature: 'exams', action: 'view' });
});

test('every added, changed or removed grade is posted to the student\'s personal notice board', () => {
  const { db, grades } = setup();
  const notices = idNumber => db.prepare('SELECT title, body, notice_date, visibility, created_by FROM student_notices WHERE id_number = ? ORDER BY id').all(idNumber);

  grades.saveExamGrades(1, [{ id_number: '111', grade: 70 }], 5);
  grades.saveExamGrades(1, [{ id_number: '111', grade: 70 }], 5); // אותו ציון — בלי מודעה נוספת
  grades.saveStudentGrade(1, '111', '85.5', 5);
  grades.saveStudentGrade(1, '111', '', 5);
  grades.saveStudentGrade(1, '222', '', 5); // אין ציון למחוק — בלי מודעה

  assert.deepEqual(notices('111').map(n => n.body), [
    'נוסף ציון במבחן "מבחן ישן בלי ברקוד": 70.',
    'הציון במבחן "מבחן ישן בלי ברקוד" עודכן מ־70 ל־85.5.',
    'הציון במבחן "מבחן ישן בלי ברקוד" (85.5) נמחק.',
  ]);
  assert.ok(notices('111').every(n => n.visibility === 'all' && n.notice_date === '2026-12-17' && n.created_by === 5));
  assert.equal(notices('111')[0].title, 'ציון חדש: מבחן ישן בלי ברקוד');
  assert.equal(notices('222').length, 0);
  db.close();
});

test('a failed bulk save posts no notices', () => {
  const { db, grades } = setup();
  assert.throws(() => grades.saveExamGrades(1, [{ id_number: '111', grade: 80 }, { id_number: '222', grade: 'x' }], 1));
  assert.equal(db.prepare('SELECT COUNT(*) AS c FROM student_notices').get().c, 0);
  assert.equal(buildGradeNotice('מבחן', 90, 90), null);
  db.close();
});
