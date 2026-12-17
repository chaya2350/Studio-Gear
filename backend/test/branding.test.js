const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBranding, publicBranding, isDemoMode } = require('../branding');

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

test('the default seminar is gur, and SEMINAR picks another folder', () => {
  assert.equal(loadBranding({}).shortName, 'סמינר גור');
  assert.equal(loadBranding({ SEMINAR: 'demo' }).name, 'סמינר לדוגמה');
  assert.throws(() => loadBranding({ SEMINAR: '../etc' }));
});

test('demo mode is off unless DEMO_MODE is set', () => {
  assert.equal(isDemoMode({}), false);
  assert.equal(isDemoMode({ DEMO_MODE: '1' }), true);
  assert.equal(isDemoMode({ DEMO_MODE: 'true' }), true);
  const seminar = loadBranding({ SEMINAR: 'demo' });
  assert.deepEqual(Object.keys(publicBranding(seminar, false)).sort(), ['demo', 'fullName', 'name', 'samples', 'shortName']);
  assert.ok(publicBranding(seminar, true).demoLogin.email);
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
  assert.deepEqual(offenders, []);
});

// הדמו נשלח לסמינרים אחרים: אסור שיופיעו בו הלוגו או נייר המכתבים של סמינר אמיתי
test('the demo folder does not reuse another seminar\'s logo or letterhead', () => {
  const { createHash } = require('crypto');
  const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const demo = loadBranding({ SEMINAR: 'demo' });
  for (const name of fs.readdirSync(path.join(root, 'seminars')).filter((n) => n !== 'demo')) {
    const other = loadBranding({ SEMINAR: name });
    for (const file of ['logo.png', 'blank-background.png', 'landing/equipment.png', 'landing/exams.png', 'landing/schedule.png']) {
      const a = path.join(demo.publicDir, file);
      const b = path.join(other.publicDir, file);
      if (fs.existsSync(a) && fs.existsSync(b)) assert.notEqual(hash(a), hash(b), `demo/${file} זהה לקובץ של ${name}`);
    }
  }
});
