export type PresenceStatus = 'active' | 'online' | 'offline';

export const PRESENCE_LABELS: Record<PresenceStatus, string> = {
  active: 'משתמשת',
  online: 'נמצאת',
  offline: 'לא נמצאת',
};

export const PRESENCE_HINTS: Record<PresenceStatus, string> = {
  active: 'המערכת פתוחה ונעשה בה שימוש בחמש הדקות האחרונות',
  online: 'המערכת פתוחה, ללא פעילות בחמש הדקות האחרונות',
  offline: 'המערכת סגורה',
};

const TIME_ZONE = 'Asia/Jerusalem';

function israelDateKey(ms: number): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ms));
}

/** תאריך היום בשעון ישראל, YYYY-MM-DD */
export function israelToday(nowMs: number = Date.now()): string {
  return israelDateKey(nowMs);
}

/** "14:05" בשעון ישראל */
export function formatClock(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Intl.DateTimeFormat('he-IL', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(ms));
}

/** "עכשיו", "לפני 3 דקות", "לפני שעה", "לפני 4 שעות" — לפעולה אחרונה של מי שמחוברת */
export function relativeTime(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const minutes = Math.floor(Math.max(0, nowMs - ms) / 60_000);
  if (minutes < 1) return 'עכשיו';
  if (minutes === 1) return 'לפני דקה';
  if (minutes === 2) return 'לפני שתי דקות';
  if (minutes < 60) return `לפני ${minutes} דקות`;
  const hours = Math.floor(minutes / 60);
  if (hours === 1) return 'לפני שעה';
  if (hours === 2) return 'לפני שעתיים';
  return `לפני ${hours} שעות`;
}

/** "היום 14:05", "אתמול 09:12", "28/11 16:40", "28/11/2025" — למי שלא נמצאת */
export function lastSeenText(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return 'לא נכנסה עדיין';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  const day = israelDateKey(ms);
  const today = israelDateKey(nowMs);
  const yesterday = israelDateKey(Date.parse(`${today}T12:00:00Z`) - 24 * 60 * 60 * 1000);
  const clock = formatClock(iso);
  if (day === today) return `היום ${clock}`;
  if (day === yesterday) return `אתמול ${clock}`;
  const [y, m, d] = day.split('-');
  return day.slice(0, 4) === today.slice(0, 4) ? `${d}/${m} ${clock}` : `${d}/${m}/${y}`;
}

/** "09:00" או "09:00–09:40" לרשומה מקובצת */
export function timeRange(at: string, until: string): string {
  const from = formatClock(at);
  const to = formatClock(until);
  return to && to !== from ? `${from}–${to}` : from;
}

export const ACTIVITY_ICONS: Record<string, string> = {
  login: '🔑',
  logout: '🚪',
  open: '💻',
  page: '👁',
  action: '✏️',
  log: '📝',
};
