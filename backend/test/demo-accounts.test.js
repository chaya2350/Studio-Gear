const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { initializeDemoAccounts, isExpired, isOwner, demoAccessGuard, OWNER_EMAIL } = require('../demo-accounts');

function setup() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, role TEXT, active INTEGER DEFAULT 1);
    CREATE TABLE sessions (token_hash TEXT, user_id INTEGER, expires_at TEXT);`);
  initializeDemoAccounts(db);
  db.prepare("INSERT INTO users (id, name, email, role) VALUES (1, 'owner', ?, 'admin'), (2, 'client', 'c@example.com', 'admin'), (3, 'demo', 'demo@demo.example', 'admin')").run(OWNER_EMAIL);
  return db;
}

function run(guard, user, path, method = 'GET') {
  let status = 200; let body = null; let passed = false;
  const res = { status(code) { status = code; return this; }, json(b) { body = b; return this; } };
  guard({ user, path, method }, res, () => { passed = true; });
  return { status, body, passed };
}

test('demo account expires after its week and is blocked with demo_expired', () => {
  const db = setup();
  const guard = demoAccessGuard(db);
  db.prepare('INSERT INTO demo_accounts (user_id, expires_at) VALUES (2, ?)').run(new Date(Date.now() + 86400000).toISOString());
  assert.equal(isExpired(db, 2), false);
  assert.equal(run(guard, { id: 2, email: 'c@example.com' }, '/students').passed, true);
  db.prepare('UPDATE demo_accounts SET expires_at = ? WHERE user_id = 2').run(new Date(Date.now() - 1000).toISOString());
  const blocked = run(guard, { id: 2, email: 'c@example.com' }, '/students');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.code, 'demo_expired');
  assert.equal(blocked.body.contact_email, 'mcpsmartcode@gmail.com');
});

test('permanent demo user never expires, and only the owner manages users and backups', () => {
  const db = setup();
  const guard = demoAccessGuard(db);
  assert.equal(isExpired(db, 3), false);
  assert.equal(isOwner({ email: OWNER_EMAIL }), true);
  assert.equal(run(guard, { id: 3, email: 'demo@demo.example' }, '/users', 'POST').status, 403);
  assert.equal(run(guard, { id: 3, email: 'demo@demo.example' }, '/backups').status, 403);
  assert.equal(run(guard, { id: 3, email: 'demo@demo.example' }, '/users').passed, true);
  assert.equal(run(guard, { id: 1, email: OWNER_EMAIL }, '/users', 'POST').passed, true);
});
