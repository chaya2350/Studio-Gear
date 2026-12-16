const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const Database = require('better-sqlite3');
const { createSandboxes } = require('../demo-sandbox');

async function withServer(fn) {
  const baseDb = new Database(':memory:');
  baseDb.exec("CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT); INSERT INTO notes (text) VALUES ('בסיס');");
  const sandboxes = createSandboxes(baseDb, { enabled: true });
  const db = sandboxes.db;
  // משפט שהוכן מראש, כמו במודולים של השרת
  const insert = db.prepare('INSERT INTO notes (text) VALUES (?)');
  const app = express();
  app.use(express.json());
  app.use(sandboxes.middleware);
  app.get('/api/notes', (_req, res) => res.json(db.prepare('SELECT text FROM notes ORDER BY id').all().map(r => r.text)));
  app.post('/api/notes', (req, res) => { db.transaction(() => insert.run(req.body.text))(); res.json({ ok: true }); });
  const server = app.listen(0);
  const url = `http://127.0.0.1:${server.address().port}`;
  try { await fn({ url, baseDb, sandboxes }); } finally { server.close(); }
}

function client(url) {
  let cookie = '';
  return async (path, options = {}) => {
    const res = await fetch(url + path, { ...options, headers: { 'Content-Type': 'application/json', Cookie: cookie, ...(options.headers || {}) } });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return res;
  };
}

test('each browser gets its own copy and the base database is never changed', async () => {
  await withServer(async ({ url, baseDb, sandboxes }) => {
    const a = client(url);
    const b = client(url);
    const first = await a('/api/notes');
    const gen = first.headers.get('x-demo-box');
    assert.match(gen, /^[a-f0-9]{16}$/);
    assert.deepEqual(await first.json(), ['בסיס']);
    assert.equal((await a('/api/notes')).headers.get('x-demo-box'), gen);

    await a('/api/notes', { method: 'POST', body: JSON.stringify({ text: 'של א' }) });
    await b('/api/notes', { method: 'POST', body: JSON.stringify({ text: 'של ב' }) });

    assert.deepEqual(await (await a('/api/notes')).json(), ['בסיס', 'של א']);
    assert.deepEqual(await (await b('/api/notes')).json(), ['בסיס', 'של ב']);
    assert.deepEqual(baseDb.prepare('SELECT text FROM notes').all().map(r => r.text), ['בסיס']);
    assert.equal(sandboxes.boxCount(), 2);

    // איפוס: העותק נמחק ונבנה מחדש מהבסיס, והדפדפן מקבל סימון לשדר מחדש
    await a('/api/demo/box/reset', { method: 'POST' });
    const after = await a('/api/notes');
    assert.notEqual(after.headers.get('x-demo-box'), gen);
    assert.deepEqual(await after.json(), ['בסיס']);
  });
});
