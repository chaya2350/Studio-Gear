const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
  normalizeFamilyLeaveSettings, getFamilyLeaveSettings, saveFamilyLeaveSettings, excusedAbsenceDates
} = require('../family-event-leave');

const off = { enabled: false };

test('wedding window excuses every absence from a week before to a week after', () => {
  const settings = normalizeFamilyLeaveSettings({
    wedding: { enabled: true, days_before: 7, days_after: 7 }, engagement: off
  });
  const student = { wedding_date: '2027-01-14' };
  const excused = excusedAbsenceDates(student, ['2027-01-06', '2027-01-07', '2027-01-14', '2027-01-21', '2027-01-22'], settings);
  assert.deepEqual([...excused.keys()], ['2027-01-07', '2027-01-14', '2027-01-21']);
  assert.equal(excused.get('2027-01-14'), 'חתונה');
});

test('engagement quota in the same week counts distinct days in order', () => {
  const settings = normalizeFamilyLeaveSettings({
    wedding: off, engagement: { enabled: true, days_before: 0, days_after: 6, max_days: 2 }
  });
  const student = { engagement_date: '2027-01-03', wedding_date: '2027-04-01' };
  const excused = excusedAbsenceDates(student, ['2027-01-05', '2027-01-04', '2027-01-04', '2027-01-06', '2027-01-02'], settings);
  assert.deepEqual([...excused.keys()], ['2027-01-04', '2027-01-05']);
});

test('engagement quota until the wedding, without double counting wedding days', () => {
  const settings = normalizeFamilyLeaveSettings({
    wedding: { enabled: true, days_before: 7, days_after: 7 },
    engagement: { enabled: true, days_before: 0, until_wedding: true, max_days: 4 }
  });
  const student = { engagement_date: '2027-01-03', wedding_date: '2027-03-10' };
  const absences = ['2027-01-10', '2027-01-20', '2027-02-01', '2027-03-05', '2027-03-08', '2027-02-15', '2027-02-20', '2027-03-12'];
  const excused = excusedAbsenceDates(student, absences, settings);
  assert.deepEqual([...excused.entries()].sort(), [
    ['2027-01-10', 'אירוסין'], ['2027-01-20', 'אירוסין'], ['2027-02-01', 'אירוסין'], ['2027-02-15', 'אירוסין'],
    ['2027-03-05', 'חתונה'], ['2027-03-08', 'חתונה'], ['2027-03-12', 'חתונה']
  ]);
});

test('no leave without event dates or when disabled', () => {
  const settings = normalizeFamilyLeaveSettings({ wedding: { enabled: false }, engagement: { enabled: true, max_days: 3 } });
  assert.equal(excusedAbsenceDates({ wedding_date: '2027-01-01' }, ['2027-01-01'], settings).size, 0);
});

test('settings are validated and persisted', () => {
  const db = new Database(':memory:');
  try {
    db.exec('CREATE TABLE schedule_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL)');
    assert.equal(getFamilyLeaveSettings(db).wedding.enabled, false);
    assert.throws(() => saveFamilyLeaveSettings(db, { wedding: { enabled: true, days_before: -1 } }), /ימים לפני/);
    assert.throws(() => saveFamilyLeaveSettings(db, { engagement: { enabled: true, max_days: 0 } }), /מספר ימי החופש/);
    saveFamilyLeaveSettings(db, {
      wedding: { enabled: true, days_before: 7, days_after: 7, max_days: '' },
      engagement: { enabled: true, until_wedding: true, days_after: 50, max_days: '4' }
    });
    const saved = getFamilyLeaveSettings(db);
    assert.deepEqual(saved.wedding, { enabled: true, days_before: 7, days_after: 7, until_wedding: false, max_days: null });
    assert.deepEqual(saved.engagement, { enabled: true, days_before: 0, days_after: 0, until_wedding: true, max_days: 4 });
  } finally {
    db.close();
  }
});
