const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Database = require('better-sqlite3');
const { restoreDatabaseFrom } = require('../backup-restore');

// המערכת הנוכחית: סכמה חדשה (עמודה נוספת בכל טבלה, הרשאות מפורטות, מפתחות זרים)
const CURRENT_SCHEMA = `
  CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT NOT NULL, graduate_address TEXT DEFAULT '');
  CREATE TABLE equipment (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE loans (
    id INTEGER PRIMARY KEY,
    equipment_id INTEGER NOT NULL REFERENCES equipment(id),
    borrower_name TEXT,
    payment_method_id INTEGER
  );
  CREATE TABLE role_permissions (
    role_key TEXT NOT NULL, permission_key TEXT NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('view', 'create', 'edit', 'delete')),
    enabled INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (role_key, permission_key, action)
  );
`;

// גיבוי מגרסה ישנה: בלי העמודות החדשות, והרשאות בפורמט 'change'
const OLD_BACKUP_SCHEMA = `
  CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE equipment (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE loans (id INTEGER PRIMARY KEY, equipment_id INTEGER NOT NULL REFERENCES equipment(id), borrower_name TEXT);
  CREATE TABLE role_permissions (
    role_key TEXT NOT NULL, permission_key TEXT NOT NULL, action TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (role_key, permission_key, action)
  );
`;

function setup(backupSchema = OLD_BACKUP_SCHEMA, fillBackup) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-restore-'));
  const backupPath = path.join(dir, 'backup.db');
  const backup = new Database(backupPath);
  backup.pragma('foreign_keys = OFF'); // מאפשר לבנות גם גיבוי "שבור" לבדיקה
  backup.exec(backupSchema);
  fillBackup(backup);
  backup.close();

  const db = new Database(path.join(dir, 'current.db'));
  db.pragma('foreign_keys = ON');
  db.exec(CURRENT_SCHEMA);
  db.exec(`
    INSERT INTO students VALUES ('111', 'לוי שרה', 'רחוב הנביאים 1');
    INSERT INTO equipment VALUES (1, 'מצלמה חדשה');
    INSERT INTO loans VALUES (1, 1, 'לוי שרה', 7);
    INSERT INTO role_permissions VALUES ('secretary', 'students', 'view', 1);
  `);
  return { db, backupPath, cleanup: () => { db.close(); fs.rmSync(dir, { recursive: true, force: true }); } };
}

const fillOldBackup = backup => backup.exec(`
  INSERT INTO students VALUES ('222', 'כהן רחל'), ('333', 'פרידמן לאה');
  INSERT INTO equipment VALUES (5, 'חצובה'), (6, 'תאורה');
  INSERT INTO loans VALUES (10, 5, 'כהן רחל'), (11, 6, 'פרידמן לאה');
  INSERT INTO role_permissions VALUES ('secretary', 'students', 'view', 1), ('secretary', 'students', 'change', 1);
`);

test('restores a backup from an older schema: missing columns get defaults, nothing is skipped', () => {
  const { db, backupPath, cleanup } = setup(OLD_BACKUP_SCHEMA, fillOldBackup);
  try {
    const result = restoreDatabaseFrom(db, backupPath);
    assert.equal(result.success, true);

    assert.deepEqual(db.prepare('SELECT * FROM students ORDER BY id_number').all(), [
      { id_number: '222', name: 'כהן רחל', graduate_address: '' },
      { id_number: '333', name: 'פרידמן לאה', graduate_address: '' }
    ]);
    assert.deepEqual(db.prepare('SELECT id, equipment_id, payment_method_id FROM loans ORDER BY id').all(), [
      { id: 10, equipment_id: 5, payment_method_id: null },
      { id: 11, equipment_id: 6, payment_method_id: null }
    ]);
    const loans = result.details.find(d => d.table === 'loans');
    assert.deepEqual(loans.new_columns_with_defaults, ['payment_method_id']);
  } finally { cleanup(); }
});

test('legacy "change" permissions are converted to create/edit/delete', () => {
  const { db, backupPath, cleanup } = setup(OLD_BACKUP_SCHEMA, fillOldBackup);
  try {
    restoreDatabaseFrom(db, backupPath);
    const actions = db.prepare("SELECT action FROM role_permissions WHERE role_key = 'secretary' ORDER BY action").all().map(r => r.action);
    assert.deepEqual(actions, ['create', 'delete', 'edit', 'view']);
  } finally { cleanup(); }
});

test('restore keeps foreign keys enabled afterwards and can run twice (no "backup_db is locked")', () => {
  const { db, backupPath, cleanup } = setup(OLD_BACKUP_SCHEMA, fillOldBackup);
  try {
    restoreDatabaseFrom(db, backupPath);
    restoreDatabaseFrom(db, backupPath);
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(db.prepare('PRAGMA database_list').all().some(d => d.name === 'backup_db'), false);
  } finally { cleanup(); }
});

test('a failing table rolls back the whole restore — no table is emptied', () => {
  // הגיבוי חסר עמודה שהיא NOT NULL בלי ברירת מחדל במערכת → ההעתקה של equipment חייבת להיכשל
  const brokenSchema = OLD_BACKUP_SCHEMA.replace(
    'CREATE TABLE equipment (id INTEGER PRIMARY KEY, name TEXT NOT NULL);',
    'CREATE TABLE equipment (id INTEGER PRIMARY KEY, title TEXT);'
  );
  const { db, backupPath, cleanup } = setup(brokenSchema, backup => backup.exec(`
    INSERT INTO students VALUES ('222', 'כהן רחל');
    INSERT INTO equipment VALUES (5, 'חצובה');
    INSERT INTO loans VALUES (10, 5, 'כהן רחל');
  `));
  try {
    const before = db.prepare('SELECT * FROM students').all();
    assert.throws(() => restoreDatabaseFrom(db, backupPath), /שחזור הטבלה "equipment" נכשל.*שום נתון לא שונה/);
    // students שוחזרה לפני equipment בסדר האלפביתי? לא משנה — הכול חוזר לקדמותו
    assert.deepEqual(db.prepare('SELECT * FROM students').all(), before);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM loans').get().n, 1);
    assert.equal(db.prepare('SELECT name FROM equipment').get().name, 'מצלמה חדשה');
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  } finally { cleanup(); }
});

test('rows in newer tables that point to records missing from the backup are removed', () => {
  const { db, backupPath, cleanup } = setup(OLD_BACKUP_SCHEMA, fillOldBackup);
  try {
    // טבלה שנוספה אחרי הגיבוי: תקלה על פריט 1 (לא קיים בגיבוי) ותקלה על פריט 5 (קיים)
    db.exec(`
      CREATE TABLE equipment_maintenance (id INTEGER PRIMARY KEY, equipment_id INTEGER NOT NULL REFERENCES equipment(id), note TEXT);
      INSERT INTO equipment VALUES (5, 'חצובה ישנה');
      INSERT INTO equipment_maintenance VALUES (1, 1, 'עדשה סדוקה'), (2, 5, 'רגל רופפת');
    `);
    const result = restoreDatabaseFrom(db, backupPath);
    assert.deepEqual(result.removed_orphans, { equipment_maintenance: 1 });
    assert.deepEqual(db.prepare('SELECT id FROM equipment_maintenance').all(), [{ id: 2 }]);
    assert.equal(db.pragma('foreign_key_check').length, 0);
  } finally { cleanup(); }
});

test('a backup with broken links between tables is rejected without changing data', () => {
  const { db, backupPath, cleanup } = setup(OLD_BACKUP_SCHEMA, backup => backup.exec(`
    INSERT INTO students VALUES ('222', 'כהן רחל');
    INSERT INTO equipment VALUES (5, 'חצובה');
    INSERT INTO loans VALUES (10, 99, 'כהן רחל');
  `));
  try {
    assert.throws(() => restoreDatabaseFrom(db, backupPath), /קישורים שבורים.*שום נתון לא שונה/);
    assert.equal(db.prepare('SELECT name FROM students').get().name, 'לוי שרה');
  } finally { cleanup(); }
});
