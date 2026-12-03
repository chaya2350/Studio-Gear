const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
  familyFirstName, countStudentsToReorder, normalizeStudentNameOrder, nameSearchCondition,
} = require('../student-name-order');

const extra = (fields) => JSON.stringify(fields);

test('given-first name with a family field is reordered', () => {
  assert.equal(familyFirstName('רחל כהן', extra({ 'שם פרטי': 'רחל', 'שם משפחה': 'כהן' })), 'כהן רחל');
  assert.equal(familyFirstName('רחל לאה כהן', extra({ 'שם משפחה': 'כהן' })), 'כהן רחל לאה');
  assert.equal(familyFirstName('רחל בן דוד', extra({ 'שם משפחה': 'בן דוד' })), 'בן דוד רחל');
  assert.equal(familyFirstName('  רחל   כהן ', extra({ 'משפחה': ' כהן ' })), 'כהן רחל');
  // שני / שלושה שמות פרטיים יחד עם שם משפחה כפול
  assert.equal(familyFirstName('רחל לאה בן דוד', extra({ 'שם פרטי': 'רחל לאה', 'שם משפחה': 'בן דוד' })), 'בן דוד רחל לאה');
  assert.equal(familyFirstName('חיה שרה רבקה כהן', extra({ 'שם פרטי': 'חיה שרה רבקה', 'שם משפחה': 'כהן' })), 'כהן חיה שרה רבקה');
  // the given names happen to contain the family word — only the trailing one moves
  assert.equal(familyFirstName('לוי רחל לוי', extra({ 'שם משפחה': 'לוי' })), null); // already starts with family
  assert.equal(familyFirstName('רחל דוד לאה דוד', extra({ 'שם משפחה': 'דוד' })), 'דוד רחל דוד לאה');
  assert.equal(familyFirstName('רחל כהן', { 'שם משפחה': 'כהן' }), 'כהן רחל'); // already-parsed object
});

test('names that are already family-first, or uncertain, are left alone', () => {
  assert.equal(familyFirstName('כהן רחל', extra({ 'שם משפחה': 'כהן' })), null);
  assert.equal(familyFirstName('כהן', extra({ 'שם משפחה': 'כהן' })), null);
  assert.equal(familyFirstName('כהן כהן', extra({ 'שם משפחה': 'כהן' })), null);
  // family name not at the end → cannot know the order
  assert.equal(familyFirstName('רחל לוי', extra({ 'שם משפחה': 'כהן' })), null);
  // family name is only a suffix of the last word, not a whole word
  assert.equal(familyFirstName('רחל אבוכהן', extra({ 'שם משפחה': 'כהן' })), null);
  // no family field (e.g. students added by hand, which are saved family-first already)
  assert.equal(familyFirstName('רחל כהן', '{}'), null);
  assert.equal(familyFirstName('רחל כהן', null), null);
  assert.equal(familyFirstName('רחל כהן', 'not json'), null);
  assert.equal(familyFirstName('', extra({ 'שם משפחה': 'כהן' })), null);
});

function setupDb() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT NOT NULL, extra_data TEXT NOT NULL DEFAULT '{}');
    CREATE TABLE loans (id INTEGER PRIMARY KEY, borrower_name TEXT NOT NULL, borrower_id_number TEXT);
  `);
  const add = db.prepare('INSERT INTO students VALUES (?, ?, ?)');
  add.run('1', 'רחל כהן', extra({ 'שם פרטי': 'רחל', 'שם משפחה': 'כהן' }));
  add.run('2', 'לוי לאה', extra({ 'שם פרטי': 'לאה', 'שם משפחה': 'לוי' }));   // already ok
  add.run('3', 'שרה מזרחי', '{}');                                             // unknown → untouched
  add.run('4', 'מרים פרידמן', extra({ 'שם משפחה': 'פרידמן' }));
  const loan = db.prepare('INSERT INTO loans (borrower_name, borrower_id_number) VALUES (?, ?)');
  loan.run('רחל כהן', '1');
  loan.run('ר. כהן', '1');          // typed differently → untouched
  loan.run('רחל כהן', '999');       // different person with same name → untouched
  loan.run('מרים פרידמן', '4');
  return db;
}

test('normalising the database: students and their loans, idempotent', () => {
  const db = setupDb();
  try {
    assert.equal(countStudentsToReorder(db), 2);
    assert.equal(normalizeStudentNameOrder(db), 2);
    const names = db.prepare('SELECT id_number, name FROM students ORDER BY id_number').all();
    assert.deepEqual(names.map(r => r.name), ['כהן רחל', 'לוי לאה', 'שרה מזרחי', 'פרידמן מרים']);
    const loans = db.prepare('SELECT borrower_name FROM loans ORDER BY id').all().map(r => r.borrower_name);
    assert.deepEqual(loans, ['כהן רחל', 'ר. כהן', 'רחל כהן', 'פרידמן מרים']);
    // second run changes nothing
    assert.equal(countStudentsToReorder(db), 0);
    assert.equal(normalizeStudentNameOrder(db), 0);
    // ORDER BY name now sorts by family name
    assert.deepEqual(
      db.prepare("SELECT name FROM students WHERE extra_data != '{}' ORDER BY name").all().map(r => r.name),
      ['כהן רחל', 'לוי לאה', 'פרידמן מרים']
    );
  } finally { db.close(); }
});

test('works when there is no loans table', () => {
  const db = new Database(':memory:');
  try {
    db.exec("CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT NOT NULL, extra_data TEXT NOT NULL DEFAULT '{}')");
    db.prepare('INSERT INTO students VALUES (?, ?, ?)').run('1', 'רחל כהן', extra({ 'שם משפחה': 'כהן' }));
    assert.equal(normalizeStudentNameOrder(db), 1);
  } finally { db.close(); }
});

test('name search does not depend on word order', () => {
  const db = setupDb();
  try {
    normalizeStudentNameOrder(db);
    const find = (q) => {
      const c = nameSearchCondition('name', q);
      return db.prepare(`SELECT name FROM students WHERE ${c.sql} ORDER BY name`).all(...c.params).map(r => r.name);
    };
    assert.deepEqual(find('רחל כהן'), ['כהן רחל']);
    assert.deepEqual(find('כהן רחל'), ['כהן רחל']);
    assert.deepEqual(find('כהן'), ['כהן רחל']);
    assert.deepEqual(find('  רח   כה '), ['כהן רחל']);   // partial words, extra spaces
    assert.deepEqual(find('רחל לוי'), []);
    assert.deepEqual(find(''), []);
  } finally { db.close(); }
});
