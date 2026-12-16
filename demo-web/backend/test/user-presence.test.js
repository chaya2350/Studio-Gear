const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
  initializeUserActivity, createPresenceTracker, israelDayRange, israelToday, pageLabel, normalizePagePath,
} = require('../user-presence');

const SEC = 1000;
const MIN = 60 * SEC;
const TAB = 'tab-aaaaaaaa';
const TAB2 = 'tab-bbbbbbbb';

function setup(startIso = '2026-12-03T08:00:00.000Z') {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
    INSERT INTO users VALUES (1, 'רחל כהן'), (2, 'לאה לוי'), (3, 'שרה מזרחי');
    CREATE TABLE students (id_number TEXT PRIMARY KEY, name TEXT);
    INSERT INTO students VALUES ('123456789', 'מרים פרידמן');
  `);
  initializeUserActivity(db);
  const clock = { t: Date.parse(startIso) };
  const tracker = createPresenceTracker(db, { now: () => clock.t, featureLabels: { students: 'תלמידות' } });
  const users = db.prepare('SELECT id, name FROM users').all();
  const statuses = () => Object.fromEntries(tracker.snapshot(users).map(u => [u.id, u.status]));
  return { db, clock, tracker, users, statuses };
}

test('three levels: active, online (open but idle) and offline', () => {
  const { clock, tracker, statuses, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, page: '/students', idleMs: 0 });
    tracker.heartbeat(2, { tabId: TAB, page: '/', idleMs: 6 * MIN });
    assert.deepEqual(statuses(), { 1: 'active', 2: 'online', 3: 'offline' });

    // 5 minutes without interaction (but the tab keeps sending heartbeats) → online
    clock.t += 5 * MIN + SEC;
    tracker.heartbeat(1, { tabId: TAB, page: '/students', idleMs: 5 * MIN + SEC });
    tracker.heartbeat(2, { tabId: TAB, page: '/', idleMs: 11 * MIN });
    assert.deepEqual(statuses(), { 1: 'online', 2: 'online', 3: 'offline' });

    // interaction again → active
    clock.t += 30 * SEC;
    tracker.heartbeat(1, { tabId: TAB, page: '/students', idleMs: 2 * SEC });
    assert.equal(statuses()[1], 'active');
  } finally { db.close(); }
});

test('exactly 5 minutes idle is still active; one ms more is online', () => {
  const { tracker, statuses, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, idleMs: 5 * MIN });
    assert.equal(statuses()[1], 'active');
    tracker.heartbeat(2, { tabId: TAB, idleMs: 5 * MIN + 1 });
    assert.equal(statuses()[2], 'online');
  } finally { db.close(); }
});

test('heartbeats that stop (crash / sleep) become offline after the window', () => {
  const { clock, tracker, statuses, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, idleMs: 0 });
    clock.t += 150 * SEC;
    assert.equal(statuses()[1], 'active');
    clock.t += 1;
    assert.equal(statuses()[1], 'offline');
  } finally { db.close(); }
});

test('closing the tab makes the user offline immediately', () => {
  const { tracker, statuses, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, idleMs: 0 });
    tracker.leave(1, TAB);
    assert.equal(statuses()[1], 'offline');
  } finally { db.close(); }
});

test('with two tabs, closing one keeps the user present; the most active tab wins', () => {
  const { tracker, statuses, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, idleMs: 0 });
    tracker.heartbeat(1, { tabId: TAB2, idleMs: 20 * MIN });
    assert.equal(statuses()[1], 'active');
    tracker.leave(1, TAB);
    assert.equal(statuses()[1], 'online');
    tracker.leave(1, TAB2);
    assert.equal(statuses()[1], 'offline');
  } finally { db.close(); }
});

test('a page reload (leave + same tab id) is not logged as a new "open"', () => {
  const { clock, tracker, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, page: '/', idleMs: 0 });
    tracker.leave(1, TAB);
    clock.t += 2 * SEC;
    tracker.heartbeat(1, { tabId: TAB, page: '/', idleMs: 0 });
    const kinds = db.prepare('SELECT kind FROM user_activity WHERE user_id = 1 ORDER BY id').all().map(r => r.kind);
    assert.deepEqual(kinds, ['open', 'page']);
  } finally { db.close(); }
});

test('a second tab while already present is not a new "open"; returning after closing is', () => {
  const { clock, tracker, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, idleMs: 0 });
    tracker.heartbeat(1, { tabId: TAB2, idleMs: 0 });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_activity WHERE kind = 'open'").get().n, 1);
    tracker.leave(1, TAB);
    tracker.leave(1, TAB2);
    clock.t += 60 * MIN;
    tracker.heartbeat(1, { tabId: 'tab-cccccccc', idleMs: 0 });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_activity WHERE kind = 'open'").get().n, 2);
  } finally { db.close(); }
});

test('page changes are logged once per change, with a Hebrew label and the student name', () => {
  const { clock, tracker, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, page: '/students-table', idleMs: 0 });
    clock.t += 30 * SEC;
    tracker.heartbeat(1, { tabId: TAB, page: '/students-table', idleMs: 0 });
    clock.t += 30 * SEC;
    tracker.heartbeat(1, { tabId: TAB, page: '/students/123456789?tab=exams', idleMs: 0 });
    const day = tracker.dayActivity(1, '2026-12-03');
    assert.deepEqual(day.items.map(i => i.label), ['פתיחת המערכת', 'טבלת תלמידות', 'כרטיס תלמידה · מרים פרידמן']);
    assert.equal(day.pages_viewed, 2);
  } finally { db.close(); }
});

test('actions are logged and consecutive identical entries are grouped with a count', () => {
  const { clock, tracker, db } = setup();
  try {
    tracker.recordLogin(1);
    tracker.recordAction(1, 'PUT', '/students/1', 'students');
    clock.t += MIN;
    tracker.recordAction(1, 'PUT', '/students/2', 'students');
    tracker.recordAction(1, 'DELETE', '/loans/5', 'loans');
    tracker.recordAction(1, 'POST', '/students/import', 'students');
    tracker.recordAction(1, 'GET', '/students', 'students'); // reads are not actions
    const day = tracker.dayActivity(1, '2026-12-03');
    assert.deepEqual(day.items.map(i => [i.label, i.count]), [
      ['התחברות', 1],
      ['עדכון · תלמידות', 2],
      ['מחיקה · loans', 1],
      ['ייבוא · תלמידות', 1],
    ]);
    assert.equal(day.actions, 4);
    assert.equal(day.items[1].at, '2026-12-03T08:00:00.000Z');
    assert.equal(day.items[1].until, '2026-12-03T08:01:00.000Z');
  } finally { db.close(); }
});

test('day activity uses the Israel calendar day and merges the old activity_log', () => {
  const { clock, tracker, db } = setup('2026-12-02T21:59:00.000Z'); // 23:59 Israel time, Dec 2
  try {
    db.exec(`CREATE TABLE activity_log (id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, details TEXT, created_at TEXT);
      INSERT INTO activity_log VALUES (1, 1, 'הוסיפה הערת צוות', 'לבדוק ציוד', '2026-12-02 22:30:00');`);
    tracker.recordAction(1, 'POST', '/loans', 'loans');      // Dec 2 in Israel
    clock.t += 2 * MIN;                                      // 00:01 Israel time, Dec 3
    tracker.recordAction(1, 'DELETE', '/loans/1', 'loans');
    assert.deepEqual(tracker.dayActivity(1, '2026-12-02').items.map(i => i.label), ['הוספה · loans']);
    assert.deepEqual(tracker.dayActivity(1, '2026-12-03').items.map(i => i.label),
      ['מחיקה · loans', 'הוסיפה הערת צוות: לבדוק ציוד']);
    assert.equal(tracker.dayActivity(1, '2026-12-04').items.length, 0);
  } finally { db.close(); }
});

test('snapshot sorts by status, reports last seen and who was active today', () => {
  const { clock, tracker, users, db } = setup();
  try {
    tracker.heartbeat(3, { tabId: TAB, page: '/loans', idleMs: 10 * MIN });
    tracker.heartbeat(2, { tabId: TAB, page: '/exams', idleMs: 0 });
    tracker.recordAction(1, 'POST', '/loans', 'loans');
    tracker.leave(1, TAB);
    clock.t += MIN;
    const snap = tracker.snapshot(users);
    assert.deepEqual(snap.map(u => [u.id, u.status, u.active_today]), [[2, 'active', true], [3, 'online', true], [1, 'offline', true]]);
    assert.equal(snap[0].current_page, 'מבחנים');
    assert.equal(snap[2].last_seen_at, '2026-12-03T08:00:00.000Z');
    assert.equal(snap[2].current_page, null);
  } finally { db.close(); }
});

test('a user with no activity at all is offline and not active today', () => {
  const { tracker, users, db } = setup();
  try {
    const user = tracker.snapshot(users).find(u => u.id === 3);
    assert.equal(user.status, 'offline');
    assert.equal(user.active_today, false);
    assert.equal(user.last_seen_at, null);
  } finally { db.close(); }
});

test('activity from yesterday shows as last seen but not as active today', () => {
  const { clock, tracker, users, db } = setup();
  try {
    tracker.recordLogin(3);
    clock.t += 24 * 60 * MIN;
    const user = tracker.snapshot(users).find(u => u.id === 3);
    assert.equal(user.active_today, false);
    assert.equal(user.last_seen_at, '2026-12-03T08:00:00.000Z');
  } finally { db.close(); }
});

test('invalid heartbeats are rejected and bad values are clamped', () => {
  const { tracker, statuses, db } = setup();
  try {
    assert.equal(tracker.heartbeat(1, {}), false);
    assert.equal(tracker.heartbeat(1, { tabId: 'short' }), false);
    assert.equal(tracker.heartbeat(1, { tabId: '../../etc/passwd' }), false);
    assert.equal(tracker.heartbeat(1, null), false);
    assert.equal(statuses()[1], 'offline');
    // negative idle → treated as 0; missing idle → treated as idle (online, not active)
    assert.equal(tracker.heartbeat(1, { tabId: TAB, idleMs: -500 }), true);
    assert.equal(statuses()[1], 'active');
    assert.equal(tracker.heartbeat(2, { tabId: TAB }), true);
    assert.equal(statuses()[2], 'online');
    // a foreign / external page is ignored
    tracker.heartbeat(2, { tabId: TAB, page: 'https://evil.example/x' });
    tracker.heartbeat(2, { tabId: TAB, page: '//evil.example' });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM user_activity WHERE kind = 'page'").get().n, 0);
  } finally { db.close(); }
});

test('another user cannot close my tab', () => {
  const { tracker, statuses, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, idleMs: 0 });
    tracker.leave(2, TAB);
    assert.equal(statuses()[1], 'active');
  } finally { db.close(); }
});

test('tab count per user is capped', () => {
  const { clock, tracker, db } = setup();
  try {
    for (let i = 0; i < 50; i += 1) {
      clock.t += 1;
      tracker.heartbeat(1, { tabId: `tab-${String(i).padStart(8, '0')}`, idleMs: 0 });
    }
    // still works, and the newest tab is tracked
    assert.equal(tracker.statusOf(1).status, 'active');
  } finally { db.close(); }
});

test('forgetUser removes live presence (deactivated / password reset)', () => {
  const { tracker, statuses, db } = setup();
  try {
    tracker.heartbeat(1, { tabId: TAB, idleMs: 0 });
    tracker.forgetUser(1);
    assert.equal(statuses()[1], 'offline');
  } finally { db.close(); }
});

test('old activity is purged after 90 days', () => {
  const { clock, tracker, db } = setup();
  try {
    tracker.recordLogin(1);
    clock.t += 91 * 24 * 60 * MIN;
    tracker.recordLogin(1);
    tracker.purgeOld();
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM user_activity').get().n, 1);
  } finally { db.close(); }
});

test('Israel day range handles winter and summer time', () => {
  assert.deepEqual(israelDayRange('2026-12-03'), { start: '2026-12-02T22:00:00.000Z', end: '2026-12-03T22:00:00.000Z' });
  assert.deepEqual(israelDayRange('2026-07-01'), { start: '2026-06-30T21:00:00.000Z', end: '2026-07-01T21:00:00.000Z' });
  // DST change days (Israel: last Friday... and last Sunday of October in 2026: Oct 25)
  const octChange = israelDayRange('2026-10-25');
  assert.equal(octChange.start, '2026-10-24T21:00:00.000Z');
  assert.equal(octChange.end, '2026-10-25T22:00:00.000Z');
  assert.equal(israelToday(Date.parse('2026-12-02T22:30:00Z')), '2026-12-03');
  assert.equal(israelToday(Date.parse('2026-12-02T21:30:00Z')), '2026-12-02');
});

test('page labels and path normalisation', () => {
  assert.equal(pageLabel('/'), 'דף הבית');
  assert.equal(pageLabel('/students/123'), 'כרטיס תלמידה');
  assert.equal(pageLabel('/students-table'), 'טבלת תלמידות');
  assert.equal(pageLabel('/teachers/search'), 'רשימת מורות');
  assert.equal(pageLabel('/teachers/7'), 'כרטיס מורה');
  assert.equal(pageLabel('/calendar/personal'), 'לוח שנה');
  assert.equal(pageLabel('/something-new'), '/something-new');
  assert.equal(normalizePagePath('/a?b=1#c'), '/a');
  assert.equal(normalizePagePath('a'), null);
  assert.equal(normalizePagePath(42), null);
  assert.equal(normalizePagePath('/' + 'x'.repeat(300)), null);
});
