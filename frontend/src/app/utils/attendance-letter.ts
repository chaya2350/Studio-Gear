// מכתבי נוכחות (התרעה / נזיפה / התראה אחרונה) — HTML מוכן להדפסה.

export type AttendanceLetterType = 'warning' | 'reprimand' | 'final';
export type AttendanceLetterCategory = 'kodesh' | 'track' | 'overall' | 'subject';

export const LETTER_TYPE_LABELS: Record<AttendanceLetterType, string> = {
  warning: 'מכתב התרעה',
  reprimand: 'מכתב נזיפה',
  final: 'התראה אחרונה',
};

export const LETTER_CATEGORY_LABELS: Record<AttendanceLetterCategory, string> = {
  kodesh: 'שיעורי הקודש',
  track: 'שיעורי המסלול',
  overall: 'השיעורים',
  subject: 'שיעור',
};

export interface AttendanceLetterData {
  letterType: AttendanceLetterType;
  category: AttendanceLetterCategory;
  subject?: string | null;
  studentName: string;
  className: string;
  attendancePct: number | null;
  requiredPct: number | null;
  note?: string | null;
  issuedDate: string; // YYYY-MM-DD
  hebrewDate?: string;
  seminaryName: string;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, ch => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string
  ));
}

function formatDate(date: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date.split('-').reverse().join('/') : date;
}

/** "שיעורי הקודש" / "שיעור חומש" וכו'. */
export function letterAreaLabel(category: AttendanceLetterCategory, subject?: string | null): string {
  return category === 'subject' && subject ? `שיעור ${subject}` : LETTER_CATEGORY_LABELS[category];
}

/** גוף המכתב, כפסקאות טקסט. */
export function attendanceLetterParagraphs(data: AttendanceLetterData): string[] {
  const area = letterAreaLabel(data.category, data.subject);
  const numbers = data.attendancePct === null
    ? ''
    : ` אחוז הנוכחות שלך ב${area} עומד כעת על ${data.attendancePct}%` +
      (data.requiredPct !== null ? `, בעוד שהנוכחות הנדרשת בסמינר היא ${data.requiredPct}%.` : '.');

  if (data.letterType === 'warning') {
    return [
      `ממעקב הנוכחות עולה כי נעדרת מ${area} יותר מהמותר.${numbers}`,
      'אנו פונות אלייך כדי שתוכלי לתקן את המצב בזמן. נבקש להקפיד מעתה על נוכחות מלאה ובזמן בכל השיעורים.',
      'נשמח לעמוד לרשותך אם יש קושי או סיבה מיוחדת להיעדרויות — אפשר לפנות למזכירות או למחנכת הכיתה.',
    ];
  }
  if (data.letterType === 'reprimand') {
    return [
      `למרות הפניות הקודמות, הנוכחות שלך ב${area} עדיין אינה עומדת בדרישות הסמינר.${numbers}`,
      'אנו רואות זאת בחומרה. המשך ההיעדרויות עלול לפגוע בזכאות לתעודה ולהשתתפות בפעילויות הסמינר.',
      'עלייך לתקן את הנוכחות באופן מיידי ולהגיע לשיחה עם המחנכת בימים הקרובים.',
    ];
  }
  return [
    `זוהי התראה אחרונה בעניין הנוכחות שלך ב${area}.${numbers}`,
    'אם לא יחול שיפור מיידי, הנהלת הסמינר תיאלץ לשקול צעדים, לרבות פגיעה בזכאות לתעודה.',
    'יש לתאם פגישה עם הנהלת הסמינר בהקדם, בהשתתפות ההורים.',
  ];
}

export function attendanceLetterHtml(data: AttendanceLetterData): string {
  const title = LETTER_TYPE_LABELS[data.letterType];
  const paragraphs = attendanceLetterParagraphs(data).map(p => `<p>${escapeHtml(p)}</p>`).join('');
  const note = data.note?.trim() ? `<p class="note">${escapeHtml(data.note.trim())}</p>` : '';
  const dateLine = [data.hebrewDate, formatDate(data.issuedDate)].filter(Boolean).map(escapeHtml).join(' · ');
  return `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8">
<title>${escapeHtml(title)} - ${escapeHtml(data.studentName)}</title>
<style>
@page{size:A4;margin:22mm 20mm}
body{font-family:'David','Frank Ruehl CLM','Arial',sans-serif;color:#1f2937;font-size:16px;line-height:1.8;margin:0}
.brand{display:flex;align-items:center;gap:18px;border-bottom:3px solid #c5a45d;padding-bottom:14px;margin-bottom:24px}
.brand img{width:96px;height:72px;object-fit:contain}
.brand-name{font-size:20px;font-weight:700;color:#536b60}
.date{text-align:left;color:#4b5563;margin-bottom:18px}
.to{margin-bottom:18px}
h1{text-align:center;font-size:24px;margin:10px 0 22px;letter-spacing:.5px}
.note{border-right:3px solid #c5a45d;padding-right:12px;color:#374151}
.sign{margin-top:48px}
.sign .line{display:inline-block;width:180px;border-bottom:1px solid #9ca3af;margin-top:30px}
</style></head><body>
<header class="brand"><img src="/logo.png" alt="" onerror="this.remove()"><div class="brand-name">${escapeHtml(data.seminaryName)}</div></header>
<div class="date">${dateLine}</div>
<div class="to">לכבוד<br>התלמידה <strong>${escapeHtml(data.studentName)}</strong>${data.className ? `<br>כיתה ${escapeHtml(data.className)}` : ''}</div>
<h1>הנדון: ${escapeHtml(title)} — נוכחות ב${escapeHtml(letterAreaLabel(data.category, data.subject))}</h1>
<p>שלום רב,</p>
${paragraphs}
${note}
<div class="sign">בברכה,<br>הנהלת ${escapeHtml(data.seminaryName)}<br><span class="line"></span></div>
<script>window.onload=()=>window.print()</script>
</body></html>`;
}

/** פותח חלון הדפסה עם המכתב. מחזיר false אם הדפדפן חסם את החלון. */
export function printAttendanceLetter(data: AttendanceLetterData): boolean {
  const win = window.open('', '_blank');
  if (!win) return false;
  win.document.write(attendanceLetterHtml(data));
  win.document.close();
  return true;
}
