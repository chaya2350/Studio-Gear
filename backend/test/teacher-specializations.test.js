const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
  initializeSpecializations, loadContext, collectUnknown, resolveSpecializationField,
  registerTeacherSpecializationRoutes, validateSpecializationInput
} = require('../teacher-specializations');

function setup() {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE tracks (id INTEGER PRIMARY KEY, name TEXT NOT NULL, merged_into INTEGER);
    CREATE TABLE teachers (id INTEGER PRIMARY KEY, name TEXT, specialization TEXT);
    INSERT INTO tracks VALUES (1, 'מתמטיקה', NULL), (2, 'חינוך מיוחד', NULL), (3, 'ייעוץ מס', NULL), (4, 'ייעוץ ישן', 3);
    INSERT INTO teachers VALUES
      (1, 'א', 'מת׳'), (2, 'ב', 'חינוך מיוחד'), (3, 'ג', 'ח"מ, מתמטיקה'), (4, 'ד', 'קודש'), (5, 'ה', NULL), (6, 'ו', 'מזכירה');
  `);
  initializeSpecializations(db);
  return db;
}

function routesFor(db) {
  const handlers = new Map();
  const app = {};
  for (const method of ['get', 'put']) app[method] = (path, handler) => handlers.set(`${method} ${path}`, handler);
  registerTeacherSpecializationRoutes(app, db);
  return (method, path, body) => {
    const response = { status: 200, body: null };
    const res = { status(code) { response.status = code; return this; }, json(value) { response.body = value; return this; } };
    handlers.get(`${method} ${path}`)({ body }, res);
    return response;
  };
}

test('options are active tracks plus the system roles', () => {
  const ctx = loadContext(setup());
  assert.deepEqual(ctx.trackNames, ['חינוך מיוחד', 'ייעוץ מס', 'מתמטיקה']);
  assert.ok(ctx.options.includes('קודש'));
  assert.ok(!ctx.options.includes('ייעוץ ישן'));
});

test('groups unknown values with a suggested track', () => {
  const db = setup();
  const unknown = collectUnknown(db.prepare('SELECT name, specialization FROM teachers').all(), loadContext(db), {}, 'check');
  const byValue = Object.fromEntries(unknown.map(item => [item.value, item]));
  assert.deepEqual(Object.keys(byValue).sort(), ['ח"מ', 'מת׳'].sort());
  assert.equal(byValue['מת׳'].suggestion, 'מתמטיקה');
  assert.equal(byValue['ח"מ'].suggestion, 'חינוך מיוחד');
});

test('fix applies chosen mappings, keeps skipped values and remembers aliases for imports', () => {
  const db = setup();
  const call = routesFor(db);
  const result = call('put', '/api/teachers/specialization-fix', { mappings: { 'מת׳': 'מתמטיקה', 'ח"מ': 'חינוך מיוחד' } });
  assert.equal(result.body.updated, 2);
  const values = db.prepare('SELECT specialization FROM teachers ORDER BY id').all().map(row => row.specialization);
  assert.deepEqual(values, ['מתמטיקה', 'חינוך מיוחד', 'חינוך מיוחד, מתמטיקה', 'קודש', null, 'מזכירה']);

  const ctx = loadContext(db);
  assert.equal(resolveSpecializationField('מת׳', ctx).value, 'מתמטיקה');
});

test('fix rejects a target outside the list', () => {
  const result = routesFor(setup())('put', '/api/teachers/specialization-fix', { mappings: { 'מת׳': 'לא קיים' } });
  assert.equal(result.status, 400);
});

test('manual input only accepts listed values, except ones the teacher already has', () => {
  const db = setup();
  assert.equal(validateSpecializationInput(db, 'מתמטיקה, קודש').value, 'מתמטיקה, קודש');
  assert.ok(validateSpecializationInput(db, 'מת׳').error);
  assert.equal(validateSpecializationInput(db, 'מת׳', 'מת׳').value, 'מת׳');
});
