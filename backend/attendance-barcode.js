// ברקוד של שיעור בדף נוכחות.
//
// הפורמט הקומפקטי: A + 14 ספרות — מורה (4), שנה (2, מספר האות: א=01 … ת=22), מקבילה (2), תאריך YYMMDD (6).
// למשל A00120501261217 → מורה 12, שנה ה, מקבילה 1, 17/12/2026.
// הסיבות: (1) בפורמט הישן ATT-T12-ה1-2026-12-17 יש אות עברית, וקוד 128 לא מקודד אותה —
// הסורק מחזיר תו אחר (למשל ×) והשרת דחה את הברקוד. (2) הפורמט הישן ארוך (כ־300 מודולים), כך שבתא של יום
// בדף A4 כל פס יצא דק מדי לסריקה. ספרות נדחסות בזוגות, והקוד החדש קצר בערך פי שניים.
// הפורמט הישן עדיין נקלט, כדי שדפים שכבר הודפסו ימשיכו לעבוד.

const HEBREW_LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';
// "ש" — מה שסורק במקלדת בפריסה עברית מקליד במקום A
const COMPACT_RE = /^[Aaש](\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/;
const LEGACY_RE = /^ATT-T(\d+)-([^-]+)-(\d{4}-\d{2}-\d{2})$/i;

function pad(value, length) {
  return String(value).padStart(length, '0');
}

function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function legacyAttendanceCode(teacherId, classYear, classParallel, date) {
  return `ATT-T${teacherId}-${classYear}${classParallel}-${date}`;
}

function encodeAttendanceCode(teacherId, classYear, classParallel, date) {
  const teacher = Number(teacherId);
  const yearIndex = HEBREW_LETTERS.indexOf(String(classYear || '').trim()) + 1;
  const parallel = String(classParallel ?? '').trim();
  const fits = Number.isInteger(teacher) && teacher >= 1 && teacher <= 9999 &&
    yearIndex > 0 && /^\d{1,2}$/.test(parallel) && isIsoDate(date) && date.startsWith('20');
  if (!fits) return legacyAttendanceCode(teacherId, classYear, classParallel, date);
  const [yyyy, mm, dd] = date.split('-');
  return `A${pad(teacher, 4)}${pad(yearIndex, 2)}${pad(Number(parallel), 2)}${yyyy.slice(2)}${mm}${dd}`;
}

/**
 * מפענח ברקוד שיעור. מחזיר { teacherId, classYear, classParallel, date } או null.
 * classYear הוא null כשהאות העברית בברקוד ישן הגיעה משובשת; אז המתקשר משלים אותה ממערכת השעות.
 */
function parseAttendanceCode(rawBarcode) {
  const barcode = String(rawBarcode || '').trim();
  const compact = COMPACT_RE.exec(barcode);
  if (compact) {
    const [, teacher, yearIndex, parallel, yy, mm, dd] = compact;
    const classYear = HEBREW_LETTERS[Number(yearIndex) - 1];
    const date = `20${yy}-${mm}-${dd}`;
    if (!classYear || !isIsoDate(date) || Number(teacher) < 1) return null;
    return { teacherId: Number(teacher), classYear, classParallel: String(Number(parallel)), date };
  }
  const legacy = LEGACY_RE.exec(barcode);
  if (!legacy) return null;
  const [, teacher, classPart, date] = legacy;
  if (!isIsoDate(date)) return null;
  const classMatch = /^(.*?)(\d+)$/.exec(classPart);
  if (!classMatch) return null;
  const [, yearPart, parallel] = classMatch;
  const classYear = /^[\u05d0-\u05ea]+$/.test(yearPart) ? yearPart : null;
  return { teacherId: Number(teacher), classYear, classParallel: parallel, date };
}

function isAttendanceSessionCode(barcode) {
  return parseAttendanceCode(barcode) !== null;
}

module.exports = { HEBREW_LETTERS, encodeAttendanceCode, legacyAttendanceCode, parseAttendanceCode, isAttendanceSessionCode };
