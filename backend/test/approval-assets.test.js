const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const Database = require('better-sqlite3');
const { hashPassword } = require('../auth-utils');
const assets = require('../approval-assets');

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(24)
]);

function typesDb() {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE approval_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, template TEXT NOT NULL,
    signature TEXT NOT NULL DEFAULT 'principal', type TEXT NOT NULL DEFAULT 'regular');
    INSERT INTO approval_types (name, template, signature) VALUES ('א', 'x', 'principal'), ('ב', 'y', 'secretary');`);
  return db;
}

test('existing approval types keep the signature they had before the migration', () => {
  const db = typesDb();
  try {
    assets.initializeApprovalAssetsSchema(db, name => name === 'principal.png');
    const signers = assets.listSigners(db);
    assert.deepEqual(signers.map(s => [s.title, s.has_image]), [['המנהלת', true], ['המזכירות', false]]);
    const types = assets.listApprovalTypes(db);
    assert.deepEqual(types[0].signers.map(s => s.title), ['המנהלת']);
    assert.deepEqual(types[1].signers.map(s => s.title), ['המזכירות']);
    assert.equal(types[0].has_background, false);
    assert.equal('background_file' in types[0], false);

    // הרצה חוזרת לא מוסיפה חותמות כפולות, ומחברת קובץ ישן שהונח בתיקייה מאוחר יותר
    assets.initializeApprovalAssetsSchema(db, () => true);
    assert.deepEqual(assets.listSigners(db).map(s => [s.title, s.has_image]), [['המנהלת', true], ['המזכירות', true]]);
  } finally {
    db.close();
  }
});

test('signer selection keeps order, drops unknown ids and follows deleted signers', () => {
  const db = typesDb();
  try {
    assets.initializeApprovalAssetsSchema(db);
    const teacher = assets.createSigner(db, 'המורה', 'signer-abc.png');
    assert.deepEqual(assets.normalizeSignerIds(db, [teacher.id, 1, 1, 999, 'x']), [teacher.id, 1]);
    assert.deepEqual(assets.normalizeSignerIds(db, JSON.stringify([2])), [2]);
    assert.deepEqual(assets.normalizeSignerIds(db, 'not json'), []);

    db.prepare('UPDATE approval_types SET signer_ids = ? WHERE id = 1').run(JSON.stringify([teacher.id, 1]));
    assert.deepEqual(assets.deleteSigner(db, teacher.id), { file: 'signer-abc.png' });
    assert.deepEqual(assets.listApprovalTypes(db)[0].signer_ids, [1]);
    assert.equal(assets.deleteSigner(db, teacher.id), null);
  } finally {
    db.close();
  }
});

test('only real PNG, JPEG and WebP content is accepted and stored names stay inside the folder', () => {
  assert.equal(assets.detectImageExtension(PNG), '.png');
  assert.equal(assets.detectImageExtension(Buffer.from([0xff, 0xd8, 0xff, 0, 0, 0, 0, 0, 0, 0, 0, 0])), '.jpg');
  assert.equal(assets.detectImageExtension(Buffer.from('RIFF0000WEBPVP8 ', 'ascii')), '.webp');
  assert.equal(assets.detectImageExtension(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg">')), null);
  assert.equal(assets.isSafeStoredName('principal.png'), true);
  assert.equal(assets.isSafeStoredName('../studio.db'), false);
  assert.equal(assets.isSafeStoredName('a/b.png'), false);
  assert.match(assets.randomImageName('signer', '.png'), /^signer-[0-9a-f]{32}\.png$/);
  assert.ok(assets.cleanSignerTitle('  ').error);
  assert.equal(assets.cleanSignerTitle(' המורה ').title, 'המורה');
});

test('signatures and backgrounds can be uploaded, chosen per approval type and removed', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-approval-assets-'));
  process.env.STUDIO_DATA_DIR = dataDir;
  process.env.NODE_ENV = 'test';
  const { app, db } = require('../index');
  const { salt, hash } = hashPassword('Test-Password-123');
  db.prepare(`INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
    VALUES ('Admin', 'admin-assets@test.local', ?, ?, 'admin', 1, ?)`).run(salt, hash, new Date().toISOString());

  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    delete process.env.STUDIO_DATA_DIR;
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  assert.equal((await fetch(`${baseUrl}/api/approval-signers`)).status, 401);

  const login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin-assets@test.local', password: 'Test-Password-123' })
  });
  const cookie = login.headers.get('set-cookie').split(';', 1)[0];
  const api = (url, init = {}) => fetch(`${baseUrl}${url}`, { ...init, headers: { cookie, ...(init.headers || {}) } });
  const imageForm = (fields, buffer = PNG, mime = 'image/png') => {
    const form = new FormData();
    for (const [key, value] of Object.entries(fields)) form.append(key, value);
    if (buffer) form.append('image', new Blob([buffer], { type: mime }), 'sig.png');
    return form;
  };

  const svg = await api('/api/approval-signers', {
    method: 'POST', body: imageForm({ title: 'המורה' }, Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'image/png')
  });
  assert.equal(svg.status, 400);

  const created = await api('/api/approval-signers', { method: 'POST', body: imageForm({ title: 'המורה' }) });
  assert.equal(created.status, 200);
  const teacher = await created.json();
  assert.equal(teacher.has_image, true);

  const image = await api(teacher.image_url);
  assert.equal(image.status, 200);
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), PNG);

  const principal = (await (await api('/api/approval-signers')).json()).find(s => s.title === 'המנהלת');
  const newType = await api('/api/approval-types', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'אישור בדיקה', template: '{{שם}}', type: 'regular', signer_ids: [teacher.id, principal.id, 12345] })
  });
  const { id: typeId } = await newType.json();

  const background = await api(`/api/approval-types/${typeId}/background`, { method: 'PUT', body: imageForm({}) });
  assert.equal(background.status, 200);

  let type = (await (await api('/api/approval-types')).json()).find(x => x.id === typeId);
  assert.deepEqual(type.signers.map(s => s.title), ['המורה', 'המנהלת']);
  assert.equal(type.has_background, true);
  assert.equal((await api(type.background_url)).status, 200);

  const renamed = await api(`/api/approval-signers/${teacher.id}`, { method: 'PUT', body: imageForm({ title: 'מחנכת הכיתה' }, null) });
  assert.equal((await renamed.json()).title, 'מחנכת הכיתה');

  assert.equal((await api(`/api/approval-signers/${teacher.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await api(`/api/approval-types/${typeId}/background`, { method: 'DELETE' })).status, 200);
  type = (await (await api('/api/approval-types')).json()).find(x => x.id === typeId);
  assert.deepEqual(type.signer_ids, [principal.id]);
  assert.equal(type.has_background, false);

  // הקבצים שנמחקו לא נשארים בתיקייה
  await new Promise(resolve => setTimeout(resolve, 50));
  const left = fs.readdirSync(path.join(dataDir, 'signatures'));
  assert.deepEqual(left, []);
});
