import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { tap } from 'rxjs';
import { isDemoMode } from './branding.service';

// פרויקט דמו: הנתונים בשרת נשארים כמו שהם. כל שינוי שעושים נשמר בדפדפן הזה בלבד (localStorage),
// לשבוע. כשהשרת מחזיר מזהה עותק חדש (X-Demo-Box), משדרים לו מחדש את השינויים.
const STORAGE_KEY = 'demo-changes-v1';
const GEN_KEY = 'demo-box-gen';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BYTES = 4_000_000;
const SKIP = [/^\/api\/presence\//, /^\/api\/auth\//, /^\/api\/demo\//, /^\/api\/demo-accounts/, /^\/api\/public\//];

interface JournalEntry { method: string; url: string; body: string | null }
interface Journal { started: string; entries: JournalEntry[] }

function readJournal(): Journal | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) as Journal : null;
  } catch {
    return null;
  }
}

function writeJournal(journal: Journal) {
  try {
    const text = JSON.stringify(journal);
    if (text.length <= MAX_BYTES) localStorage.setItem(STORAGE_KEY, text);
  } catch { /* האחסון מלא — השינוי נשאר רק עד שהשרת יתאפס */ }
}

/** מתי השינויים בדפדפן הזה יימחקו (או null אם עוד לא נעשו שינויים) */
export function demoChangesResetAt(): Date | null {
  const journal = readJournal();
  return journal ? new Date(Date.parse(journal.started) + WEEK_MS) : null;
}

function pathOf(url: string): string {
  try { return new URL(url, window.location.origin).pathname; } catch { return url; }
}

function post(path: string) {
  return fetch(path, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: '{}' });
}

// בתחילת הטעינה: שינויים בני יותר משבוע נמחקים, והעותק בשרת מתאפס
(() => {
  const journal = readJournal();
  if (journal && Date.now() - Date.parse(journal.started) > WEEK_MS) {
    localStorage.removeItem(STORAGE_KEY);
    void post('/api/demo/box/reset');
  }
})();

let replaying: Promise<void> | null = null;

async function replay(gen: string) {
  // מסמנים מראש שהעותק הזה טופל, כדי שרענון הדף לא ישדר שוב
  localStorage.setItem(GEN_KEY, gen);
  const journal = readJournal();
  let replayed = 0;
  for (const entry of journal?.entries || []) {
    try {
      await fetch(entry.url, {
        method: entry.method,
        credentials: 'include',
        headers: entry.body === null ? {} : { 'Content-Type': 'application/json' },
        body: entry.body,
      });
      replayed++;
    } catch { /* ממשיכים לשינוי הבא */ }
  }
  // מציגים את המסך מחדש עם השינויים ששוחזרו
  if (replayed) window.location.reload();
}

export const demoJournalInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isDemoMode()) return next(request);
  const path = pathOf(request.url);
  const isApi = path.startsWith('/api/');
  const isWrite = !['GET', 'HEAD', 'OPTIONS'].includes(request.method);
  const recordable = isApi && isWrite && !SKIP.some(rule => rule.test(path))
    && !(request.body instanceof FormData) && !(request.body instanceof Blob);

  return next(request).pipe(tap(event => {
    if (!(event instanceof HttpResponse)) return;
    // שרת עם עותק חדש של הדפדפן: משדרים אליו את השינויים השמורים (רק כשמחוברים)
    const gen = event.headers.get('X-Demo-Box');
    if (gen && isApi && !path.startsWith('/api/public/') && !replaying && gen !== localStorage.getItem(GEN_KEY)) {
      replaying = replay(gen).finally(() => { replaying = null; });
    }
    if (!recordable || event.status < 200 || event.status >= 300) return;
    const journal = readJournal() || { started: new Date().toISOString(), entries: [] };
    const body = request.body === null || request.body === undefined
      ? null
      : (typeof request.body === 'string' ? request.body : JSON.stringify(request.body));
    journal.entries.push({ method: request.method, url: request.urlWithParams, body });
    writeJournal(journal);
  }));
};
