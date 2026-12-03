const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hashPassword } = require('../auth-utils');

test('uploaded files are served only to signed-in users with view permission on the owning record', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-uploads-'));
  process.env.STUDIO_DATA_DIR = dataDir;
  process.env.NODE_ENV = 'test';

  const { app, db } = require('../index');
  const uploads = path.join(dataDir, 'uploads');
  const write = (name, body) => fs.writeFileSync(path.join(uploads, name), body);
  write('100-student.jpg', 'student-photo');
  write('200-camera.png', 'equipment-image');
  write('300-deposit.png', 'deposit-scan');
  write('400-orphan.pdf', 'orphan-document');
  write('500-just-uploaded.png', 'preview');
  write('600-כהן רחל.JPG', 'hebrew-name');

  db.prepare("INSERT INTO students (id_number, name, photo_url) VALUES ('000000018', 'כהן רחל', '/uploads/100-student.jpg')").run();
  db.prepare("INSERT INTO students (id_number, name, photo_url) VALUES ('000000026', 'לוי שרה', '/uploads/600-כהן רחל.JPG')").run();
  const equipmentId = db.prepare("INSERT INTO equipment (barcode, name, category, image_url) VALUES ('SG-T1', 'מצלמה', 'ציוד צילום', '/uploads/200-camera.png')").run().lastInsertRowid;
  db.prepare("INSERT INTO loans (equipment_id, borrower_name, loan_date, expected_return, deposit_scan_url) VALUES (?, 'כהן רחל', '2026-12-01', '2026-12-08', '/uploads/300-deposit.png')").run(equipmentId);
  db.prepare("INSERT INTO uploaded_file_permissions (filename, permission_key) VALUES ('500-just-uploaded.png', 'equipment')").run();

  // תפקיד שרואה רק תלמידות
  db.prepare("INSERT INTO system_roles (role_key, name, is_system) VALUES ('students_viewer', 'צופה בתלמידות', 0)").run();
  db.prepare("DELETE FROM role_permissions WHERE role_key = 'students_viewer'").run();
  db.prepare("INSERT INTO role_permissions (role_key, permission_key, action, enabled) VALUES ('students_viewer', 'students', 'view', 1)").run();

  const { salt, hash } = hashPassword('Test-Password-123');
  const addUser = db.prepare(`INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)`);
  addUser.run('מנהלת', 'admin@test.local', salt, hash, 'admin', new Date().toISOString());
  addUser.run('צופה', 'viewer@test.local', salt, hash, 'students_viewer', new Date().toISOString());

  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    delete process.env.STUDIO_DATA_DIR;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function login(email) {
    const response = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password: 'Test-Password-123' })
    });
    assert.equal(response.status, 200);
    return response.headers.get('set-cookie').split(';')[0];
  }
  const get = (file, cookie) => fetch(`${base}/uploads/${encodeURIComponent(file)}`, { headers: cookie ? { cookie } : {} });

  // בלי התחברות — אף קובץ
  assert.equal((await get('100-student.jpg')).status, 401);
  assert.equal((await get('300-deposit.png')).status, 401);

  const admin = await login('admin@test.local');
  const viewer = await login('viewer@test.local');

  // מנהלת רואה כל קובץ שיש לו בעלים, עם כותרות הגנה
  const photo = await get('100-student.jpg', admin);
  assert.equal(photo.status, 200);
  assert.equal(await photo.text(), 'student-photo');
  assert.equal(photo.headers.get('x-content-type-options'), 'nosniff');
  assert.match(photo.headers.get('content-security-policy'), /sandbox/);
  assert.match(photo.headers.get('cache-control'), /private/);
  assert.equal((await get('200-camera.png', admin)).status, 200);
  assert.equal((await get('300-deposit.png', admin)).status, 200);
  assert.equal((await get('500-just-uploaded.png', admin)).status, 200);
  assert.equal(await (await get('600-כהן רחל.JPG', admin)).text(), 'hebrew-name');

  // צופה בתלמידות: תמונות תלמידות כן; ציוד, סריקות פיקדון וקבצים רשומים לציוד — לא
  assert.equal((await get('100-student.jpg', viewer)).status, 200);
  assert.equal((await get('200-camera.png', viewer)).status, 403);
  assert.equal((await get('300-deposit.png', viewer)).status, 403);
  assert.equal((await get('500-just-uploaded.png', viewer)).status, 403);

  // קובץ שאף רשומה לא מפנה אליו, קובץ שלא קיים וניסיונות לצאת מהתיקייה — לא מוגשים
  assert.equal((await get('400-orphan.pdf', admin)).status, 404);
  assert.equal((await get('999-missing.jpg', admin)).status, 404);
  assert.equal((await fetch(`${base}/uploads/..%2Fstudio.db`, { headers: { cookie: admin } })).status, 404);
  assert.equal((await fetch(`${base}/uploads/..%5Cstudio.db`, { headers: { cookie: admin } })).status, 404);
});
