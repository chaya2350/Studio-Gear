const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { addIsraeliHolidays, generateIsraeliHolidayEvents, getSchoolHoliday } = require('../calendar-holidays');

// פסח תשפ"ז: ערב פסח ביום רביעי 21.4.2027, החג ביום חמישי 22.4.2027

test('generates Hebrew holiday events for the requested Israeli date range', async () => {
  const events = await generateIsraeliHolidayEvents('2027-04-21', '2027-04-23');

  assert.ok(events.some(event => event.title === 'ערב פסח' && event.event_date === '2027-04-21'));
  assert.ok(events.some(event => event.title === 'פסח' && event.event_date === '2027-04-22'));
  assert.ok(events.every(event => event.category === 'חג' && event.hebrew_year === 5787));
  assert.ok(events.every(event => event.event_date >= '2027-04-21' && event.event_date <= '2027-04-23'));
});

test('generates Hebrew holidays and Israeli civic observances only', async () => {
  const events = await generateIsraeliHolidayEvents('2027-04-01', '2027-05-31');
  const titles = new Set(events.map(event => event.title));

  assert.ok(titles.has('פסח'));
  assert.ok(titles.has('יום העצמאות'));
  assert.ok(titles.has('יום הזיכרון לשואה ולגבורה'));
  assert.ok(titles.has('יום הזיכרון לחללי מערכות ישראל'));
  assert.ok(!titles.has('חג המולד'));
  assert.ok(!titles.has('עיד אל-פיטר'));
});

test('stores generated holidays only once', async () => {
  const db = new Database(':memory:');
  db.exec(`
    CREATE TABLE calendar_events (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      hebrew_year INTEGER NOT NULL,
      category TEXT NOT NULL,
      source_sheet TEXT NOT NULL,
      created_at TEXT NOT NULL,
      all_day INTEGER NOT NULL DEFAULT 0,
      is_school_holiday INTEGER NOT NULL DEFAULT 0,
      UNIQUE (event_date, title, category, source_sheet)
    )
  `);
  db.prepare(`
    INSERT INTO calendar_events
      (title, event_date, hebrew_year, category, source_sheet, created_at)
    VALUES ('יום העצמאות', '2027-04-22', 5787, 'חג', 'חגים אוטומטיים', datetime('now'))
  `).run();

  const firstInsertCount = await addIsraeliHolidays(db, '2027-04-21', '2027-04-29');
  const secondInsertCount = await addIsraeliHolidays(db, '2027-04-21', '2027-04-29');
  const storedCount = db.prepare('SELECT COUNT(*) AS count FROM calendar_events').get().count;

  assert.ok(firstInsertCount > 0);
  assert.equal(secondInsertCount, 0);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS count FROM calendar_events WHERE title = 'יום העצמאות'").get().count,
    1
  );
  assert.equal(storedCount, firstInsertCount + 1);
  assert.equal(
    db.prepare("SELECT is_school_holiday FROM calendar_events WHERE title = 'פסח'").get().is_school_holiday,
    1
  );
  assert.equal(getSchoolHoliday(db, '2027-04-21').title, 'ערב פסח');
  assert.equal(getSchoolHoliday(db, '2027-04-22').title, 'פסח');
  assert.equal(getSchoolHoliday(db, '2027-04-23').title, 'חול המועד פסח');
  assert.equal(getSchoolHoliday(db, '2027-04-28').title, 'שביעי של פסח');
  assert.equal(getSchoolHoliday(db, '2027-04-29'), null);
  db.close();
});
const HOLIDAYS_TABLE = `
  CREATE TABLE calendar_events (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    event_date TEXT NOT NULL,
    hebrew_year INTEGER NOT NULL,
    category TEXT NOT NULL,
    source_sheet TEXT NOT NULL,
    created_at TEXT NOT NULL,
    notes TEXT,
    all_day INTEGER NOT NULL DEFAULT 0,
    is_school_holiday INTEGER NOT NULL DEFAULT 0,
    UNIQUE (event_date, title, category, source_sheet)
  )
`;

test('holiday dates do not depend on the server timezone', () => {
  // הבאג: בשרת בשעון ישראל כל חג נשמר יום מוקדם מדי. מריצים את אותו חישוב ב-UTC ובשעון ישראל.
  const script = `require(${JSON.stringify(path.join(__dirname, '..', 'calendar-holidays.js'))})
    .generateIsraeliHolidayEvents('2026-09-15', '2027-04-30')
    .then(h => process.stdout.write(JSON.stringify(h.map(x => x.title + '|' + x.event_date))))`;
  const run = tz => JSON.parse(execFileSync(process.execPath, ['-e', script], { env: { ...process.env, TZ: tz } }).toString());
  const utc = run('UTC');
  const israel = run('Etc/GMT-3');
  assert.deepEqual(israel, utc);
  assert.ok(utc.includes('יום כיפור|2026-09-21'));
  assert.ok(utc.includes('פורים|2027-03-23'));
  assert.ok(utc.includes('חנוכה|2026-12-05'));
  assert.ok(utc.includes('חנוכה|2026-12-11'));
});

test('holidays stored one day early by the old bug are moved to the right day, keeping their ids', async () => {
  const db = new Database(':memory:');
  db.exec(HOLIDAYS_TABLE);
  const insert = db.prepare(`
    INSERT INTO calendar_events (title, event_date, hebrew_year, category, source_sheet, created_at, notes, all_day, is_school_holiday)
    VALUES (?, ?, 5787, 'חג', 'חגים אוטומטיים', datetime('now'), ?, 1, ?)
  `);
  // כך נשמרו בשרת בשעון ישראל: הכול יום מוקדם
  const kippurId = insert.run('יום כיפור', '2026-09-20', 'הערה של המזכירות', 1).lastInsertRowid;
  insert.run('ערב יום כיפור', '2026-09-19', null, 1);
  for (let day = 4; day <= 10; day++) insert.run('חנוכה', `2026-12-${String(day).padStart(2, '0')}`, null, 0);
  // אירוע ידני באותו יום — לא שייך לחגים האוטומטיים ולא זז
  db.prepare(`INSERT INTO calendar_events (title, event_date, hebrew_year, category, source_sheet, created_at)
    VALUES ('יום הורים', '2026-09-20', 5787, 'אירוע', 'לוח בית הספר', datetime('now'))`).run();

  await addIsraeliHolidays(db, '2026-09-01', '2026-12-31');
  await addIsraeliHolidays(db, '2026-09-01', '2026-12-31'); // הרצה חוזרת לא משנה כלום

  const kippur = db.prepare("SELECT id, event_date, notes FROM calendar_events WHERE title = 'יום כיפור'").all();
  assert.deepEqual(kippur, [{ id: kippurId, event_date: '2026-09-21', notes: 'הערה של המזכירות' }]);
  assert.equal(db.prepare("SELECT event_date FROM calendar_events WHERE title = 'ערב יום כיפור'").get().event_date, '2026-09-20');
  assert.deepEqual(
    db.prepare("SELECT event_date FROM calendar_events WHERE title = 'חנוכה' ORDER BY event_date").all().map(r => r.event_date),
    ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11']
  );
  assert.equal(db.prepare("SELECT event_date FROM calendar_events WHERE title = 'יום הורים'").get().event_date, '2026-09-20');
  assert.equal(getSchoolHoliday(db, '2026-09-21').title, 'יום כיפור');
  db.close();
});
