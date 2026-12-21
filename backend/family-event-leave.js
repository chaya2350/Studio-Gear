// חופשות מאושרות לאירועים משפחתיים (חתונה / אירוסין).
// היעדרות בתקופה שהוגדרה נחשבת מאושרת ואינה נספרת באחוזי ההיעדרות.

const SETTING_KEY = 'family_event_leave';
const MAX_RANGE_DAYS = 120;

const EVENT_LABELS = { wedding: 'חתונה', engagement: 'אירוסין' };

const DEFAULT_SETTINGS = Object.freeze({
  wedding: { enabled: false, days_before: 7, days_after: 7, until_wedding: false, max_days: null },
  engagement: { enabled: false, days_before: 0, days_after: 6, until_wedding: false, max_days: 2 },
  custom: []
});

function cloneDefaults() {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
}

function wholeNumber(value, field, { min, max, allowEmpty = false }) {
  if (allowEmpty && (value === null || value === undefined || value === '')) return null;
  const number = Number(value);
  if (!Number.isInteger(number) || number < min || number > max) {
    throw new Error(`${field} צריך להיות מספר שלם בין ${min} ל־${max}`);
  }
  return number;
}

function normalizeRule(input, eventKey) {
  const label = EVENT_LABELS[eventKey];
  const defaults = DEFAULT_SETTINGS[eventKey];
  const rule = input && typeof input === 'object' ? input : {};
  const untilWedding = eventKey === 'engagement' && Boolean(rule.until_wedding);
  return {
    enabled: Boolean(rule.enabled),
    days_before: wholeNumber(rule.days_before ?? defaults.days_before, `ימים לפני ה${label}`, { min: 0, max: MAX_RANGE_DAYS }),
    days_after: untilWedding
      ? 0
      : wholeNumber(rule.days_after ?? defaults.days_after, `ימים אחרי ה${label}`, { min: 0, max: MAX_RANGE_DAYS }),
    until_wedding: untilWedding,
    max_days: wholeNumber(rule.max_days, `מספר ימי החופש ל${label}`, { min: 1, max: MAX_RANGE_DAYS, allowEmpty: true })
  };
}

const MAX_CUSTOM_EVENTS = 20;
const CUSTOM_ID_PATTERN = /^[a-z0-9_-]{1,40}$/;

// סוג אירוע נוסף שהמזכירה מגדירה (למשל: לידה, אבל). התאריך נקבע לכל תלמידה בנפרד.
function normalizeCustomRule(input, seenIds) {
  const rule = input && typeof input === 'object' ? input : {};
  const id = String(rule.id || '').trim();
  if (!CUSTOM_ID_PATTERN.test(id)) throw new Error('מזהה סוג החופשה לא תקין');
  if (seenIds.has(id)) throw new Error('סוג חופשה כפול');
  seenIds.add(id);
  const label = String(rule.label || '').trim();
  if (!label || label.length > 40) throw new Error('שם סוג החופשה צריך להיות בין תו אחד ל־40 תווים');
  const untilWedding = Boolean(rule.until_wedding);
  return {
    id,
    label,
    enabled: Boolean(rule.enabled),
    days_before: wholeNumber(rule.days_before ?? 0, `ימים לפני ${label}`, { min: 0, max: MAX_RANGE_DAYS }),
    days_after: untilWedding
      ? 0
      : wholeNumber(rule.days_after ?? 0, `ימים אחרי ${label}`, { min: 0, max: MAX_RANGE_DAYS }),
    until_wedding: untilWedding,
    max_days: wholeNumber(rule.max_days, `מספר ימי החופש ל${label}`, { min: 1, max: MAX_RANGE_DAYS, allowEmpty: true })
  };
}

function normalizeFamilyLeaveSettings(input) {
  const source = input && typeof input === 'object' ? input : {};
  if (source.custom !== undefined && !Array.isArray(source.custom)) throw new Error('רשימת סוגי החופשה אינה תקינה');
  if ((source.custom || []).length > MAX_CUSTOM_EVENTS) throw new Error(`ניתן להגדיר עד ${MAX_CUSTOM_EVENTS} סוגי חופשה נוספים`);
  const seenIds = new Set(['wedding', 'engagement']);
  return {
    wedding: normalizeRule(source.wedding, 'wedding'),
    engagement: normalizeRule(source.engagement, 'engagement'),
    custom: (source.custom || []).map(rule => normalizeCustomRule(rule, seenIds))
  };
}

// תאריכי האירועים הנוספים של תלמידה: { [id]: 'YYYY-MM-DD' }
function getCustomEventDates(db, idNumber) {
  const rows = db.prepare('SELECT event_id, event_date FROM student_family_event_dates WHERE id_number = ?').all(idNumber);
  return Object.fromEntries(rows.map(r => [r.event_id, r.event_date]));
}

function getAllCustomEventDates(db) {
  const byStudent = new Map();
  for (const r of db.prepare('SELECT id_number, event_id, event_date FROM student_family_event_dates').all()) {
    if (!byStudent.has(r.id_number)) byStudent.set(r.id_number, {});
    byStudent.get(r.id_number)[r.event_id] = r.event_date;
  }
  return byStudent;
}

function setCustomEventDate(db, idNumber, eventId, date) {
  if (date === null || date === undefined || date === '') {
    db.prepare('DELETE FROM student_family_event_dates WHERE id_number = ? AND event_id = ?').run(idNumber, eventId);
    return null;
  }
  if (!isIsoDate(date)) throw new Error('תאריך לא תקין');
  db.prepare(`
    INSERT INTO student_family_event_dates (id_number, event_id, event_date) VALUES (?, ?, ?)
    ON CONFLICT(id_number, event_id) DO UPDATE SET event_date = excluded.event_date
  `).run(idNumber, eventId, date);
  return date;
}

function ensureFamilyEventDatesTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS student_family_event_dates (
      id_number TEXT NOT NULL,
      event_id TEXT NOT NULL,
      event_date TEXT NOT NULL,
      PRIMARY KEY (id_number, event_id)
    );
  `);
}

function getFamilyLeaveSettings(db) {
  const row = db.prepare('SELECT setting_value FROM schedule_settings WHERE setting_key = ?').get(SETTING_KEY);
  if (!row) return cloneDefaults();
  try {
    return normalizeFamilyLeaveSettings(JSON.parse(row.setting_value));
  } catch {
    return cloneDefaults();
  }
}

function saveFamilyLeaveSettings(db, input) {
  const settings = normalizeFamilyLeaveSettings(input);
  db.prepare(`
    INSERT INTO schedule_settings (setting_key, setting_value) VALUES (?, ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
  `).run(SETTING_KEY, JSON.stringify(settings));
  return settings;
}

function isIsoDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime());
}

function shiftDate(date, days) {
  const shifted = new Date(`${date}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

/** טווח התאריכים (כולל) שבו חלה החופשה, או null אם אין תאריך אירוע. */
function leaveRange(rule, eventDate, weddingDate) {
  if (!rule?.enabled || !isIsoDate(eventDate)) return null;
  const from = shiftDate(eventDate, -rule.days_before);
  if (rule.until_wedding) {
    // עד יום לפני החתונה; ללא תאריך חתונה — ללא סוף (המכסה מגבילה).
    const to = isIsoDate(weddingDate) && weddingDate > eventDate ? shiftDate(weddingDate, -1) : '9999-12-31';
    return { from, to };
  }
  return { from, to: shiftDate(eventDate, rule.days_after) };
}

/**
 * מקבלת את תאריכי ההיעדרות של התלמידה ומחזירה Map של תאריך -> סיבה,
 * לתאריכים שבהם ההיעדרות מאושרת. המכסה (max_days) נספרת בימים שונים,
 * לפי סדר כרונולוגי. יום שאושר בזכות החתונה אינו נגרע ממכסת האירוסין.
 */
function excusedAbsenceDates(student, absenceDates, settings, customDates = {}) {
  const excused = new Map();
  const dates = [...new Set(absenceDates.filter(isIsoDate))].sort();
  const events = [
    { label: EVENT_LABELS.wedding, rule: settings?.wedding, eventDate: student?.wedding_date },
    { label: EVENT_LABELS.engagement, rule: settings?.engagement, eventDate: student?.engagement_date },
    ...(settings?.custom || []).map(rule => ({ label: rule.label, rule, eventDate: customDates?.[rule.id] })),
  ];
  for (const { label, rule, eventDate } of events) {
    const range = leaveRange(rule, eventDate, student?.wedding_date);
    if (!range) continue;
    let used = 0;
    for (const date of dates) {
      if (date < range.from || date > range.to || excused.has(date)) continue;
      if (rule.max_days && used >= rule.max_days) break;
      excused.set(date, label);
      used++;
    }
  }
  return excused;
}

module.exports = {
  DEFAULT_SETTINGS,
  normalizeFamilyLeaveSettings,
  getFamilyLeaveSettings,
  saveFamilyLeaveSettings,
  excusedAbsenceDates,
  getCustomEventDates,
  getAllCustomEventDates,
  setCustomEventDate,
  ensureFamilyEventDatesTable,
  leaveRange
};
