// בניית שמות קבצים לייצוא (Excel וכו') לפי מה שמוצג/מסונן במסך.

const MAX_BASE_LENGTH = 150;

/**
 * מחבר חלקי כותרת לשם קובץ תקין ב-Windows, עם סיומת.
 * חלקים ריקים מושמטים; תווים אסורים בשם קובץ מוחלפים או מוסרים.
 */
export function buildExportFileName(parts: (string | null | undefined)[], extension: string, fallback = 'ייצוא'): string {
  const joined = parts.map(p => String(p ?? '').trim()).filter(Boolean).join(' ');
  const base = sanitizeFileNamePart(joined).slice(0, MAX_BASE_LENGTH).trim() || fallback;
  const ext = extension.replace(/^\.+/, '');
  return `${base}.${ext}`;
}

function sanitizeFileNamePart(value: string): string {
  return value
    .replace(/"/g, '״')                 // מירכאות (תשפ"ה) → גרשיים עבריים
    .replace(/[\/\\|]/g, '-')            // מפרידים → מקף
    .replace(/[<>:*?\x00-\x1f\x7f]/g, '') // תווים אסורים בשם קובץ
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/, '')               // Windows לא מקבל נקודה/רווח בסוף השם
    .trim();
}

export interface StudentsExportFilter {
  mode: 'track' | 'class' | 'all';
  track?: string;
  /** תווית השנה כפי שמוצגת במסך (לאחר toStudyYear) */
  yearLabel?: string;
  /** תווית הכיתה כפי שמוצגת ברשימה, למשל "כיתה יג1" */
  classLabel?: string;
  search?: string;
  /** מסלול המרכזת, כשהמשתמשת רואה רק מסלול אחד */
  coordinatorTrack?: string | null;
}

/** "תלמידות אדריכלות א", "תלמידות כיתה יג1", "תלמידות" וכו' */
export function studentsExportFileName(filter: StudentsExportFilter): string {
  const parts = ['תלמידות'];
  if (filter.mode === 'track') {
    parts.push(filter.track || filter.coordinatorTrack || '', filter.yearLabel || '');
  } else if (filter.mode === 'class' && filter.classLabel) {
    if (filter.coordinatorTrack) parts.push(filter.coordinatorTrack);
    parts.push(filter.classLabel);
  } else if (filter.coordinatorTrack) {
    parts.push(filter.coordinatorTrack);
  }
  const search = (filter.search || '').trim();
  if (search) parts.push(`- חיפוש ${search}`);
  return buildExportFileName(parts, 'xlsx', 'תלמידות');
}
