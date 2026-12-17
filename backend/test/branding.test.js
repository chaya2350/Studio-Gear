const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBranding, publicBranding, loadSeminarHooks, defaultSeminar } = require('../branding');

const root = path.join(__dirname, '..', '..');

test('every seminar folder has a valid config and its own logo and letterhead', () => {
  for (const name of fs.readdirSync(path.join(root, 'seminars'))) {
    const seminar = loadBranding({ SEMINAR: name });
    assert.ok(seminar.name && seminar.shortName && seminar.fullName, name);
    for (const file of ['logo.png', 'blank-background.png']) {
      assert.ok(fs.existsSync(path.join(seminar.publicDir, file)), `${name}: חסר ${file}`);
    }
    for (const sample of seminar.samples) {
      assert.ok(fs.existsSync(path.join(seminar.publicDir, 'samples', `${sample}-sample.pdf`)), `${name}: חסר קובץ דוגמה ${sample}`);
    }
    assert.ok(seminar.rooms.length > 0, `${name}: אין מפת חדרים`);
  }
});

test('without SEMINAR the only seminar besides example is used; SEMINAR picks a folder', () => {
  const os = require('os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'seminars-'));
  const make = (name) => { fs.mkdirSync(path.join(root, name)); fs.writeFileSync(path.join(root, name, 'seminar.json'), '{}'); };
  make('example');
  assert.equal(defaultSeminar(root), 'example');
  make('gur');
  assert.equal(defaultSeminar(root), 'gur');
  make('other');
  assert.equal(defaultSeminar(root), 'example');
  fs.rmSync(root, { recursive: true, force: true });
  assert.equal(loadBranding({ SEMINAR: 'example' }).name, 'סמינר לדוגמה');
  assert.throws(() => loadBranding({ SEMINAR: '../etc' }));
});

test('seminar server hooks are optional, and unknown hook names are refused', () => {
  const os = require('os');
  const seminar = loadBranding({ SEMINAR: 'example' });
  assert.deepEqual(loadSeminarHooks(seminar), {});
  assert.deepEqual(Object.keys(publicBranding(seminar)).sort(), ['fullName', 'name', 'samples', 'shortName']);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seminar-hooks-'));
  fs.mkdirSync(path.join(dir, 'server'));
  fs.writeFileSync(path.join(dir, 'server', 'index.js'), "module.exports = { publicInfo: () => ({ loginHint: 'שלום' }) };");
  const fake = { ...seminar, dir };
  assert.equal(publicBranding(fake, loadSeminarHooks(fake)).loginHint, 'שלום');
  fs.writeFileSync(path.join(dir, 'server', 'index.js'), 'module.exports = { onLogn() {} };');
  delete require.cache[path.join(dir, 'server', 'index.js')];
  assert.throws(() => loadSeminarHooks(fake), /onLogn/);
  fs.rmSync(dir, { recursive: true, force: true });
});

// הקוד המשותף לא מזכיר סמינר מסוים: שם, סמל מוסד וכו' מגיעים רק מתיקיית הסמינר
test('shared code has no seminar-specific names', () => {
  const forbidden = /סמינר גור|גור ירושלים|142075|דינה כהן/;
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (['node_modules', 'dist', '.angular', 'test'].includes(entry.name)) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|js|html)$/.test(entry.name) && forbidden.test(fs.readFileSync(full, 'utf8'))) offenders.push(path.relative(root, full));
    }
  };
  walk(path.join(root, 'backend'));
  walk(path.join(root, 'frontend', 'src'));
  for (const file of ['README.md', 'Dockerfile']) {
    if (forbidden.test(fs.readFileSync(path.join(root, file), 'utf8'))) offenders.push(file);
  }
  assert.deepEqual(offenders, []);
});

// סמינר הדוגמה הוא הבסיס לדמו ולסמינרים חדשים: אסור שיופיעו בו הלוגו או נייר המכתבים של סמינר אמיתי
test('the example seminar does not reuse another seminar\'s logo or letterhead', () => {
  const { createHash } = require('crypto');
  const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const demo = loadBranding({ SEMINAR: 'example' });
  for (const name of fs.readdirSync(path.join(root, 'seminars')).filter((n) => n !== 'example')) {
    const other = loadBranding({ SEMINAR: name });
    for (const file of ['logo.png', 'blank-background.png', 'landing/equipment.png', 'landing/exams.png', 'landing/schedule.png']) {
      const a = path.join(demo.publicDir, file);
      const b = path.join(other.publicDir, file);
      if (fs.existsSync(a) && fs.existsSync(b)) assert.notEqual(hash(a), hash(b), `example/${file} זהה לקובץ של ${name}`);
    }
  }
});
