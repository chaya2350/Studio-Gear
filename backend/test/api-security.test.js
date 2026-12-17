const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createHash } = require('crypto');
const { hashPassword } = require('../auth-utils');

test('API security guards reject unauthenticated access and unconfirmed destructive actions', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-api-security-'));
  process.env.STUDIO_DATA_DIR = dataDir;
  process.env.NODE_ENV = 'test';

  const { app, db } = require('../index');
  const { salt, hash } = hashPassword('Test-Password-123');
  db.prepare(`
    INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
    VALUES (?, ?, ?, ?, 'admin', 1, ?)
  `).run('Test Admin', 'admin@test.local', salt, hash, new Date().toISOString());

  db.prepare(`
    INSERT OR IGNORE INTO users (name, email, password_salt, password_hash, role, active, created_at)
    VALUES (?, ?, ?, ?, 'secretary', 1, ?)
  `).run('Test Secretary', 'secretary@test.local', salt, hash, new Date().toISOString());

  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    delete process.env.STUDIO_DATA_DIR;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  const usersResponse = await fetch(`${baseUrl}/api/users`);
  assert.equal(usersResponse.status, 401);

  const foreignPreflight = await fetch(`${baseUrl}/api/auth/me`, {
    method: 'OPTIONS',
    headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' }
  });
  assert.equal(foreignPreflight.headers.get('access-control-allow-origin'), null);
  const devPreflight = await fetch(`${baseUrl}/api/auth/me`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:4200', 'Access-Control-Request-Method': 'GET' }
  });
  assert.equal(devPreflight.headers.get('access-control-allow-origin'), 'http://localhost:4200');

  const loginResponse = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@test.local', password: 'Test-Password-123' })
  });
  assert.equal(loginResponse.status, 200);
  const setCookie = loginResponse.headers.get('set-cookie');
  assert.ok(setCookie);
  const cookie = setCookie.split(';', 1)[0];

  const tryWrongPassword = () => fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'guess@test.local', password: 'wrong' })
  });
  for (let i = 0; i < 8; i++) assert.equal((await tryWrongPassword()).status, 401);
  const blockedLogin = await tryWrongPassword();
  assert.equal(blockedLogin.status, 429);
  assert.ok(Number(blockedLogin.headers.get('retry-after')) > 0);

  const resetMissingConfirmation = await fetch(`${baseUrl}/api/admin/reset-database`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({})
  });
  assert.equal(resetMissingConfirmation.status, 400);
  assert.equal((await resetMissingConfirmation.json()).error, 'יש לאשר במפורש את המחיקה');

  const resetWrongConfirmation = await fetch(`${baseUrl}/api/admin/reset-database`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ confirmation: 'delete everything' })
  });
  assert.equal(resetWrongConfirmation.status, 400);

  const secretaryLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'secretary@test.local', password: 'Test-Password-123' })
  });
  assert.equal(secretaryLogin.status, 200);
  const secretaryCookie = secretaryLogin.headers.get('set-cookie').split(';', 1)[0];
  db.prepare(
    "UPDATE role_permissions SET enabled = 0 WHERE role_key = 'secretary' AND permission_key = 'students' AND action = 'delete'"
  ).run();

  const secretaryReset = await fetch(`${baseUrl}/api/admin/reset-database`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: secretaryCookie },
    body: JSON.stringify({ confirmation: 'מחיקת כל התלמידות' })
  });
  assert.equal(secretaryReset.status, 403);

  const deleteTeachersWithoutConfirmation = await fetch(`${baseUrl}/api/teachers`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({})
  });
  assert.equal(deleteTeachersWithoutConfirmation.status, 400);

  const deleteTeachersWrongConfirmation = await fetch(`${baseUrl}/api/teachers`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ confirmation: 'delete' })
  });
  assert.equal(deleteTeachersWrongConfirmation.status, 400);

  const deleteTeachersConfirmed = await fetch(`${baseUrl}/api/teachers`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ confirmation: 'מחיקת כל המורות' })
  });
  assert.equal(deleteTeachersConfirmed.status, 200);

  const sensitiveAudit = db.prepare(`
    SELECT action, item_type, item_id
    FROM activity_log
    WHERE action = 'מחיקת כל המורות'
    ORDER BY id DESC
    LIMIT 1
  `).get();
  assert.equal(sensitiveAudit?.item_type, 'teacher');
  assert.equal(sensitiveAudit?.item_id, 'all');
});
