// חופשות מאושרות לאירועים משפחתיים (חתונה / אירוסין).
// היעדרות בתקופה שהוגדרה נחשבת מאושרת ואינה נספרת באחוזי ההיעדרות.

const SETTING_KEY = 'family_event_leave';
const MAX_RANGE_DAYS = 120;

const EVENT_LABELS = { wedding: 'חתונה', engagement: 'אירוסין' };

const DEFAULT_SETTINGS = Object.freeze({
  wedding: { enabled: false, days_before: 7, days_after: 7, until_wedding: false, max_days: null },
  engagement: { enabled: false, days_before: 0, days_after: 6, until_wedding: false, max_days: 2 }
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

function normalizeFamilyLeaveSettings(input) {
  const source = input && typeof input === 'object' ? input : {};
  return {
    wedding: normalizeRule(source.wedding, 'wedding'),
    engagement: normalizeRule(source.engagement, 'engagement')
  };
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
function excusedAbsenceDates(student, absenceDates, settings) {
  const excused = new Map();
  const dates = [...new Set(absenceDates.filter(isIsoDate))].sort();
  const events = [
    ['wedding', student?.wedding_date],
    ['engagement', student?.engagement_date]
  ];
  for (const [eventKey, eventDate] of events) {
    const rule = settings?.[eventKey];
    const range = leaveRange(rule, eventDate, student?.wedding_date);
    if (!range) continue;
    let used = 0;
    for (const date of dates) {
      if (date < range.from || date > range.to || excused.has(date)) continue;
      if (rule.max_days && used >= rule.max_days) break;
      excused.set(date, EVENT_LABELS[eventKey]);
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
  leaveRange
};
