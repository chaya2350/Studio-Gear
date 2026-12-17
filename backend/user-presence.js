// נוכחות משתמשות בזמן אמת + יומן פעילות יומי לכל משתמשת.
//
// שלוש רמות נוכחות:
//   active  ("משתמשת")   – המערכת פתוחה אצלה ובחמש הדקות האחרונות היא לחצה/הקלידה/גללה
//   online  ("נמצאת")    – המערכת פתוחה אצלה, בלי פעילות בחמש הדקות האחרונות
//   offline ("לא נמצאת") – המערכת סגורה אצלה
//
// כל לשונית פתוחה שולחת "דופק" (heartbeat) כל 30 שניות עם מזהה לשונית, המסך הנוכחי
// וכמה זמן עבר מהפעולה האחרונה שלה. מצב הלשוניות נשמר בזיכרון; היומן נשמר במסד.

const HEARTBEAT_INTERVAL_MS = 30 * 1000;
// דפדפנים מאטים טיימרים בלשוניות ברקע לפעם בדקה, לכן חלון "פתוח" רחב מהדופק.
const ONLINE_WINDOW_MS = 150 * 1000;
const ACTIVE_WINDOW_MS = 5 * 60 * 1000;
// לשונית שנסגרה/נעלמה נשמרת זמן קצר, כדי שרענון דף לא ייחשב "כניסה חדשה".
const TAB_FORGET_MS = 10 * 60 * 1000;
const MAX_TABS_PER_USER = 20;
const RETENTION_DAYS = 90;
const MAX_IDLE_MS = 7 * 24 * 60 * 60 * 1000;

const TAB_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

const PAGE_LABELS = [
  [/^\/$/, 'דף הבית'],
  [/^\/students-table\/?$/, 'טבלת תלמידות'],
  [/^\/students\/[^/]+\/?$/, 'כרטיס תלמידה'],
  [/^\/students\/?$/, 'חיפוש תלמידות'],
  [/^\/graduates\/?$/, 'בוגרות'],
  [/^\/teachers\/search\/?$/, 'רשימת מורות'],
  [/^\/teachers\/[^/]+\/?$/, 'כרטיס מורה'],
  [/^\/approvals\/single\/?$/, 'אישור בודד'],
  [/^\/approvals\/?$/, 'אישורים'],
  [/^\/equipment\/new\/?$/, 'הוספת ציוד'],
  [/^\/equipment\/[^/]+\/edit\/?$/, 'עריכת ציוד'],
  [/^\/equipment\/[^/]+\/?$/, 'פריט ציוד'],
  [/^\/equipment\/?$/, 'ציוד'],
  [/^\/scan\/?$/, 'סריקת ציוד'],
  [/^\/loans\/?$/, 'השאלות'],
  [/^\/checkout\/?$/, 'סל השאלה'],
  [/^\/kiosk\/?$/, 'קיוסק'],
  [/^\/calendar\/events\/[^/]+\/?$/, 'אירוע בלוח'],
  [/^\/calendar(?:\/|$)/, 'לוח שנה'],
  [/^\/my-calendar\/?$/, 'הלוח שלי'],
  [/^\/messages\/?$/, 'הודעות'],
  [/^\/admin\/?$/, 'ניהול מערכת'],
  [/^\/tracks\/?$/, 'מסלולים'],
  [/^\/exams\/scan\/?$/, 'סריקת מבחנים'],
  [/^\/exams\/[^/]+\/edit\/?$/, 'עריכת מבחן'],
  [/^\/exams\/[^/]+\/print\/?$/, 'הדפסת מבחן'],
  [/^\/exams\/?$/, 'מבחנים'],
  [/^\/database\/?$/, 'מסד נתונים'],
  [/^\/reports\/?$/, 'דוחות'],
  [/^\/pages\/?$/, 'דפים'],
  [/^\/favorites\/?$/, 'מועדפים'],
  [/^\/activity\/?$/, 'פעילות'],
  [/^\/schedule\/tracks\/?$/, 'מערכת מסלולים'],
  [/^\/schedule\/rooms\/?$/, 'מפת חדרים'],
  [/^\/schedule\/print\/?$/, 'הדפסת מערכת'],
  [/^\/schedule\/?$/, 'מערכת שעות'],
  [/^\/attendance\/scan\/?$/, 'סריקת נוכחות'],
  [/^\/attendance\/print\/?$/, 'הדפסת נוכחות'],
  [/^\/attendance\/students\/?$/, 'נוכחות תלמידות'],
  [/^\/permission-denied\/?$/, 'אין הרשאה'],
];

const EXTRA_FEATURE_LABELS = { users: 'משתמשות', roles: 'תפקידים והרשאות' };

function pageLabel(pagePath) {
  const match = PAGE_LABELS.find(([pattern]) => pattern.test(pagePath));
  return match ? match[1] : pagePath;
}

/** מנקה נתיב מסך שהגיע מהדפדפן: רק נתיב פנימי, בלי query, באורך סביר */
function normalizePagePath(value) {
  if (typeof value !== 'string') return null;
  const pathOnly = value.split(/[?#]/)[0].trim();
  if (!pathOnly.startsWith('/') || pathOnly.startsWith('//') || pathOnly.length > 200) return null;
  if (/[\x00-\x1f\x7f]/.test(pathOnly)) return null;
  return pathOnly;
}

function actionVerb(method, apiPath) {
  if (/\/import\/?$/.test(apiPath)) return 'ייבוא';
  if (method === 'POST') return 'הוספה';
  if (method === 'PUT' || method === 'PATCH') return 'עדכון';
  if (method === 'DELETE') return 'מחיקה';
  return null;
}

/** גבולות היום (שעון ישראל) כ-ISO ב-UTC. date בפורמט YYYY-MM-DD */
function israelDayRange(date) {
  const [y, m, d] = date.split('-').map(Number);
  const start = israelMidnightUtc(y, m, d);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const end = israelMidnightUtc(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

function israelMidnightUtc(y, m, d) {
  const naive = Date.UTC(y, m - 1, d);
  // מחשבים פעמיים כדי לטפל נכון בימי מעבר שעון קיץ/חורף
  let guess = naive - israelOffsetMs(naive);
  guess = naive - israelOffsetMs(guess);
  return guess;
}

function israelOffsetMs(utcMs) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jerusalem', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(new Date(utcMs)).map(p => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

function israelToday(nowMs) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(nowMs));
}

/** activity_log שומר "YYYY-MM-DD HH:MM:SS" ב-UTC (datetime('now')) */
function sqliteUtcToIso(value) {
  return value && !value.includes('T') ? `${value.replace(' ', 'T')}Z` : value;
}

function isoToSqliteUtc(iso) {
  return iso.slice(0, 19).replace('T', ' ');
}

function initializeUserActivity(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('login', 'logout', 'open', 'page', 'action')),
      label TEXT NOT NULL,
      path TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS user_activity_user_time_idx ON user_activity(user_id, created_at);
  `);
}

function createPresenceTracker(db, { now = () => Date.now(), featureLabels = {} } = {}) {
  const labels = { ...featureLabels, ...EXTRA_FEATURE_LABELS };
  const tabs = new Map(); // `${userId}:${tabId}` -> { userId, lastSeen, lastInteraction, page, closed }
  const insert = db.prepare('INSERT INTO user_activity (user_id, kind, label, path, created_at) VALUES (?, ?, ?, ?, ?)');

  function record(userId, kind, label, recordPath = '') {
    insert.run(userId, kind, String(label).slice(0, 200), String(recordPath).slice(0, 200), new Date(now()).toISOString());
  }

  function isLive(tab, t) {
    return !tab.closed && t - tab.lastSeen <= ONLINE_WINDOW_MS;
  }

  function prune(t) {
    for (const [key, tab] of tabs) {
      if (t - tab.lastSeen > TAB_FORGET_MS) tabs.delete(key);
    }
  }

  function userTabs(userId) {
    return [...tabs.values()].filter(tab => tab.userId === userId);
  }

  /** מחזיר false אם הנתונים לא תקינים */
  function heartbeat(userId, body) {
    const tabId = body?.tabId;
    if (typeof tabId !== 'string' || !TAB_ID_PATTERN.test(tabId)) return false;
    const t = now();
    prune(t);
    const idle = Number(body?.idleMs);
    const idleMs = Number.isFinite(idle) ? Math.min(Math.max(idle, 0), MAX_IDLE_MS) : MAX_IDLE_MS;
    const page = normalizePagePath(body?.page);
    const key = `${userId}:${tabId}`;
    let tab = tabs.get(key);

    if (!tab) {
      const mine = userTabs(userId);
      if (mine.length >= MAX_TABS_PER_USER) {
        // מפנים את הלשונית הישנה ביותר במקום לגדול בלי סוף
        const oldest = mine.reduce((a, b) => (a.lastSeen <= b.lastSeen ? a : b));
        tabs.delete(`${userId}:${oldest.tabId}`);
      }
      if (!mine.some(other => isLive(other, t))) record(userId, 'open', 'פתיחת המערכת', page || '');
      tab = { userId, tabId, lastSeen: t, lastInteraction: 0, page: null, closed: false };
      tabs.set(key, tab);
    }

    tab.lastSeen = t;
    tab.closed = false;
    tab.lastInteraction = Math.max(tab.lastInteraction, t - idleMs);
    if (page && page !== tab.page) {
      tab.page = page;
      record(userId, 'page', pageLabel(page), page);
    }
    return true;
  }

  function leave(userId, tabId) {
    const tab = tabs.get(`${userId}:${tabId}`);
    if (tab) tab.closed = true;
  }

  function forgetUser(userId) {
    for (const [key, tab] of tabs) if (tab.userId === userId) tabs.delete(key);
  }

  function statusOf(userId, t = now()) {
    const live = userTabs(userId).filter(tab => isLive(tab, t));
    if (!live.length) return { status: 'offline', page: null, lastInteractionAt: null };
    const latest = live.reduce((a, b) => (a.lastInteraction >= b.lastInteraction ? a : b));
    const status = t - latest.lastInteraction <= ACTIVE_WINDOW_MS ? 'active' : 'online';
    const page = latest.page || live.find(tab => tab.page)?.page || null;
    return {
      status,
      page: page ? pageLabel(page) : null,
      lastInteractionAt: latest.lastInteraction ? new Date(latest.lastInteraction).toISOString() : null,
    };
  }

  /** users: [{ id, name, ... }] → אותן משתמשות עם מצב נוכחות, ממוינות לפי מצב ואז שם */
  function snapshot(users) {
    const t = now();
    prune(t);
    const { start } = israelDayRange(israelToday(t));
    const lastRows = db.prepare(`
      SELECT user_id, MAX(created_at) AS last_at,
             SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS today_count
      FROM user_activity GROUP BY user_id
    `).all(start);
    const byUser = new Map(lastRows.map(row => [row.user_id, row]));
    const rank = { active: 0, online: 1, offline: 2 };
    return users.map(user => {
      const presence = statusOf(user.id, t);
      const history = byUser.get(user.id);
      const liveSeen = Math.max(0, ...userTabs(user.id).map(tab => tab.lastSeen));
      const historySeen = history?.last_at ? Date.parse(history.last_at) : 0;
      const lastSeen = Math.max(liveSeen, historySeen);
      return {
        ...user,
        status: presence.status,
        current_page: presence.page,
        last_interaction_at: presence.lastInteractionAt,
        last_seen_at: lastSeen ? new Date(lastSeen).toISOString() : null,
        active_today: Boolean(history?.today_count) || presence.status !== 'offline',
      };
    }).sort((a, b) => rank[a.status] - rank[b.status] || String(a.name).localeCompare(String(b.name), 'he'));
  }

  /** נקרא אחרי בקשת שינוי (POST/PUT/PATCH/DELETE) שהצליחה */
  function recordAction(userId, method, apiPath, feature) {
    const verb = actionVerb(method, apiPath);
    if (!verb) return;
    const area = labels[feature] || feature || '';
    record(userId, 'action', area ? `${verb} · ${area}` : verb, apiPath);
  }

  function recordLogin(userId) { record(userId, 'login', 'התחברות'); }
  function recordLogout(userId) { record(userId, 'logout', 'התנתקות'); }

  /** כל הפעילות של משתמשת ביום מסוים (שעון ישראל), מקובצת לפי רצפים זהים */
  function dayActivity(userId, date = israelToday(now())) {
    const { start, end } = israelDayRange(date);
    const own = db.prepare(`
      SELECT kind, label, path, created_at FROM user_activity
      WHERE user_id = ? AND created_at >= ? AND created_at < ?
      ORDER BY created_at, id
    `).all(userId, start, end);

    let logged = [];
    try {
      logged = db.prepare(`
        SELECT action, details, created_at FROM activity_log
        WHERE user_id = ? AND created_at >= ? AND created_at < ?
        ORDER BY created_at, id
      `).all(userId, isoToSqliteUtc(start), isoToSqliteUtc(end))
        .map(row => ({
          kind: 'log',
          label: row.details ? `${row.action}: ${row.details}` : row.action,
          path: '',
          created_at: sqliteUtcToIso(row.created_at),
        }));
    } catch { /* אין טבלת activity_log (למשל בבדיקות) */ }

    const rows = [...own, ...logged]
      .map(row => ({ ...row, label: describe(row) }))
      .sort((a, b) => a.created_at.localeCompare(b.created_at));

    const items = [];
    for (const row of rows) {
      const last = items[items.length - 1];
      if (last && last.kind === row.kind && last.label === row.label) {
        last.count += 1;
        last.until = row.created_at;
      } else {
        items.push({ kind: row.kind, label: row.label, at: row.created_at, until: row.created_at, count: 1 });
      }
    }
    return {
      date,
      first_at: rows[0]?.created_at || null,
      last_at: rows[rows.length - 1]?.created_at || null,
      pages_viewed: own.filter(row => row.kind === 'page').length,
      actions: own.filter(row => row.kind === 'action').length + logged.length,
      items,
    };
  }

  // מוסיף שם לתיאור כשאפשר: "כרטיס תלמידה · רחל כהן"
  function describe(row) {
    if (row.kind !== 'page') return row.label;
    const lookups = [
      [/^\/students\/([^/]+)\/?$/, 'SELECT name FROM students WHERE id_number = ?'],
      [/^\/teachers\/(\d+)\/?$/, 'SELECT name FROM teachers WHERE id = ?'],
      [/^\/equipment\/(\d+)(?:\/edit)?\/?$/, 'SELECT name FROM equipment WHERE id = ?'],
    ];
    for (const [pattern, sql] of lookups) {
      const match = row.path.match(pattern);
      if (!match) continue;
      try {
        const name = db.prepare(sql).get(decodeURIComponent(match[1]))?.name;
        if (name) return `${row.label} · ${name}`;
      } catch { /* טבלה חסרה או מזהה לא תקין */ }
    }
    return row.label;
  }

  function purgeOld() {
    const cutoff = new Date(now() - RETENTION_DAYS * 24 * 60 * 60 * 1000).toISOString();
    db.prepare('DELETE FROM user_activity WHERE created_at < ?').run(cutoff);
  }

  return { heartbeat, leave, forgetUser, statusOf, snapshot, recordAction, recordLogin, recordLogout, dayActivity, purgeOld };
}

module.exports = {
  HEARTBEAT_INTERVAL_MS,
  ONLINE_WINDOW_MS,
  ACTIVE_WINDOW_MS,
  initializeUserActivity,
  createPresenceTracker,
  israelDayRange,
  israelToday,
  pageLabel,
  normalizePagePath,
};
