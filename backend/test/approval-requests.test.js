const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const assets = require('../approval-assets');
const requests = require('../approval-requests');

function db() {
  const d = new Database(':memory:');
  d.exec(`CREATE TABLE approval_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, template TEXT NOT NULL,
    signature TEXT NOT NULL DEFAULT 'principal', type TEXT NOT NULL DEFAULT 'regular');
    CREATE TABLE approval_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, approval_type_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending');
    INSERT INTO approval_types (name, template) VALUES ('אישור לימודים', 'x');`);
  return d;
}

test('the hidden "other" type is created once and left out of the type lists', () => {
  const d = db();
  try {
    assets.initializeApprovalAssetsSchema(d, () => false);
    requests.initializeApprovalRequestsSchema(d);
    requests.initializeApprovalRequestsSchema(d);
    assert.equal(d.prepare("SELECT COUNT(*) c FROM approval_types WHERE type = 'other'").get().c, 1);
    assert.ok(requests.getOtherTypeId(d));
    assert.deepEqual(assets.listApprovalTypes(d).map(t => t.name), ['אישור לימודים']);
    const cols = d.prepare('PRAGMA table_info(approval_requests)').all().map(c => c.name);
    for (const col of ['requested_type', 'custom_title', 'custom_body']) assert.ok(cols.includes(col));
  } finally {
    d.close();
  }
});

test('an "other" request needs details of the approval it asks for', () => {
  assert.ok(requests.validateRequestedType(requests.cleanRequestedType('  ')));
  assert.equal(requests.validateRequestedType(requests.cleanRequestedType('אישור על השתתפות בקורס עזרה ראשונה')), null);
  assert.equal(requests.cleanRequestedType('א'.repeat(400)).length, 300);
});

test('edited content is trimmed, and empty fields go back to the template', () => {
  assert.deepEqual(requests.cleanContent({ title: '  אישור מיוחד ', body: 'שורה\r\nשניה ' }), { title: 'אישור מיוחד', body: 'שורה\nשניה' });
  assert.deepEqual(requests.cleanContent({ title: '', body: '   ' }), { title: null, body: null });
  assert.ok(requests.cleanContent({ body: 'א'.repeat(4001) }).error);
  assert.equal(requests.canEditContent('approved'), true);
  assert.equal(requests.canEditContent('issued'), false);
});
