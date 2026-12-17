// זיהוי ברקוד של שיעור בדף נוכחות (פורמט קומפקטי A+14 ספרות, או הפורמט הישן ATT-…).
// "ש" במקום A — כשהסורק מקליד במקלדת בפריסה עברית.
const COMPACT_RE = /^[Aaש]\d{14}$/;
const LEGACY_RE = /^ATT-T\d+-[^-]+-\d{4}-\d{2}-\d{2}$/i;

export function isAttendanceSessionBarcode(code: string): boolean {
  const value = String(code || '').trim();
  return COMPACT_RE.test(value) || LEGACY_RE.test(value);
}

// ברקוד מותאם שהוגדר במסך הניהול: C + 6 ספרות ("ב" — אותו מקש בפריסה עברית).
const CUSTOM_RE = /^[Ccב]\d{6}$/;

export function isCustomBarcode(code: string): boolean {
  return CUSTOM_RE.test(String(code || '').trim());
}
