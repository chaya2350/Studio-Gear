const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// demo-mode reads DEMO_MODE when first loaded, so the environment is set before any require
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-demo-'));
process.env.STUDIO_DATA_DIR = dataDir;
process.env.NODE_ENV = 'test';
process.env.DEMO_MODE = 'true';
process.env.DEMO_LINK_SECRET = 'test-secret';
process.env.DEMO_ADMIN_KEY = 'admin-key';

test('trial link tokens expire and reject tampering', () => {
  const { createLinkToken, verifyLinkToken } = require('../demo-mode');
  const now = Date.parse('2026-12-14T12:00:00Z');
  const token = createLinkToken('secret', { days: 7, label: 'בדיקה', now });

  const fresh = verifyLinkToken('secret', token, now + 1000);
  assert.equal(fresh.valid, true);
  assert.equal(fresh.expired, false);
  assert.equal(fresh.label, 'בדיקה');
  assert.equal(fresh.expiresAt, '2026-12-21T12:00:00.000Z');

  assert.equal(verifyLinkToken('secret', token, now + 7 * 86400000 + 1).expired, true);
  assert.equal(verifyLinkToken('other-secret', token, now).valid, false);
  const [payload, sig] = token.split('.');
  assert.equal(verifyLinkToken('secret', `${payload}x.${sig}`, now).valid, false);
  assert.equal(verifyLinkToken('secret', 'garbage', now).valid, false);
});

test('demo mode serves trial links, sample data and blocks admin actions', async (t) => {
  const { app, db } = require('../index');
  const { createLinkToken } = require('../demo-mode');
  const server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    db.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  assert.ok(db.prepare('SELECT COUNT(*) AS c FROM students').get().c >= 40, 'sample students were seeded');
  assert.equal(db.prepare("SELECT COUNT(*) AS c FROM approval_types WHERE template LIKE '%סמינר גור%'").get().c, 0);

  const badKey = await fetch(`${base}/demo-admin/links`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Demo-Admin-Key': 'wrong' }, body: '{}'
  });
  assert.equal(badKey.status, 403);

  const created = await fetch(`${base}/demo-admin/links`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Demo-Admin-Key': 'admin-key' },
    body: JSON.stringify({ days: 7, label: 'סמינר לדוגמה' })
  }).then(r => r.json());
  assert.match(created.url, /\/try\//);

  const opened = await fetch(created.url, { redirect: 'manual' });
  assert.equal(opened.status, 302);
  assert.equal(opened.headers.get('location'), '/');
  const cookies = opened.headers.getSetCookie().map(c => c.split(';')[0]);
  const linkCookie = cookies.find(c => c.startsWith('demo_link='));
  const cookieHeader = cookies.join('; ');

  const me = await fetch(`${base}/api/auth/me`, { headers: { cookie: cookieHeader } });
  assert.equal(me.status, 200);

  const brand = await fetch(`${base}/api/public/brand`, { headers: { cookie: cookieHeader } }).then(r => r.json());
  assert.equal(brand.demo, true);
  assert.ok(brand.expiresAt);

  // session lost (e.g. server restart): the trial-link cookie signs the visitor back in
  db.prepare('DELETE FROM sessions').run();
  const recovered = await fetch(`${base}/api/auth/me`, { headers: { cookie: linkCookie } });
  assert.equal(recovered.status, 200);

  const blocked = await fetch(`${base}/api/users`, {
    method: 'POST', headers: { cookie: cookieHeader, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(blocked.status, 403);
  const login = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'a@b.c', password: 'x' })
  });
  assert.equal(login.status, 403);

  const expiredToken = createLinkToken('test-secret', { days: 1, now: Date.now() - 2 * 86400000 });
  const expired = await fetch(`${base}/try/${expiredToken}`, { redirect: 'manual' });
  assert.equal(expired.headers.get('location'), '/demo-ended');
  const expiredApi = await fetch(`${base}/api/auth/me`, { headers: { cookie: `demo_link=${expiredToken}` } });
  assert.equal(expiredApi.status, 401);

  // a link carrying the seminary name greets the visitor with it
  const named = createLinkToken('test-secret', { days: 7, label: 'בית יעקב אלעד' });
  const namedCookie = `demo_link=${named}`;
  const namedMe = await fetch(`${base}/api/auth/me`, { headers: { cookie: namedCookie } }).then(r => r.json());
  assert.equal(namedMe.name, 'סמינר בית יעקב אלעד');
  const namedBrand = await fetch(`${base}/api/public/brand`, { headers: { cookie: namedCookie } }).then(r => r.json());
  assert.equal(namedBrand.orgName, 'סמינר בית יעקב אלעד');

  const logo = await fetch(`${base}/logo.png`);
  assert.match(logo.headers.get('content-type'), /svg/);
});

test('demo seeding refuses to run on a real database', () => {
  const Database = require('better-sqlite3');
  const { seedIfEmpty } = require('../demo-seed');
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE students (id INTEGER PRIMARY KEY, id_number TEXT);
    CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT);
    INSERT INTO users (email) VALUES ('real@school.org');`);
  assert.throws(() => seedIfEmpty(db, {}), /DEMO_MODE/);
  db.close();
});

test('generated sample ID numbers pass the Israeli check digit', () => {
  const { israeliId } = require('../demo-seed');
  const valid = id => id.split('').map(Number)
    .reduce((acc, d, i) => { const v = d * ((i % 2) + 1); return acc + (v > 9 ? v - 9 : v); }, 0) % 10 === 0;
  for (let i = 0; i < 50; i++) assert.ok(valid(israeliId(31000000 + i * 7919)));
});
