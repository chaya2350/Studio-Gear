// פרויקט דמו: מסד הנתונים של השרת נשאר לקריאה בלבד.
// כל דפדפן עובד על עותק זמני בזיכרון של השרת (לא נשמר בדיסק), שנבנה ממסד הבסיס.
// השינויים עצמם נשמרים בדפדפן (localStorage) לשבוע. כשהשרת מקבל דפדפן שאין לו עותק,
// הוא בונה עותק חדש עם מזהה חדש בכותרת X-Demo-Box, והדפדפן משדר אליו מחדש את השינויים השמורים אצלו.
const { randomBytes } = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const Database = require('better-sqlite3');

const COOKIE = 'demo_box';
const ID_PATTERN = /^[a-f0-9]{32}$/;
const MAX_BOXES = Number(process.env.DEMO_MAX_BOXES || 60);
const IDLE_MS = 24 * 60 * 60 * 1000;
// בקשות שתמיד רצות על מסד הבסיס: התחברות (המשתמשים מנוהלים שם)
const BASE_ONLY = new Set(['/api/auth/login', '/api/auth/google']);

function createSandboxes(baseDb, {
  enabled = process.env.DEMO_SANDBOX === 'true' || (process.env.DEMO_SANDBOX !== 'false' && process.env.NODE_ENV !== 'test'),
} = {}) {
  const als = new AsyncLocalStorage();
  const boxes = new Map(); // id -> { db, fresh, lastUsed } (סדר הכנסה = LRU)

  const current = () => als.getStore()?.db || baseDb;

  // משפט SQL שהוכן מראש רץ בכל פעם על המסד של הבקשה הנוכחית
  function lazyStatement(sql) {
    const cache = new WeakMap();
    const resolve = () => {
      const target = current();
      let stmt = cache.get(target);
      if (!stmt) { stmt = target.prepare(sql); cache.set(target, stmt); }
      return stmt;
    };
    return {
      run: (...args) => resolve().run(...args),
      get: (...args) => resolve().get(...args),
      all: (...args) => resolve().all(...args),
      iterate: (...args) => resolve().iterate(...args),
      columns: () => resolve().columns(),
      get source() { return sql; },
      get reader() { return resolve().reader; },
    };
  }

  // עטיפה של המסד: כל קריאה מגיעה למסד של הדפדפן הנוכחי, ומחוץ לבקשה — למסד הבסיס
  const db = new Proxy(baseDb, {
    get(_target, prop) {
      if (prop === 'prepare') return sql => lazyStatement(sql);
      if (prop === 'transaction') {
        return fn => {
          const run = (...args) => current().transaction(fn)(...args);
          for (const mode of ['deferred', 'immediate', 'exclusive']) {
            run[mode] = (...args) => current().transaction(fn)[mode](...args);
          }
          return run;
        };
      }
      const target = current();
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

  function readCookie(req) {
    const part = req.headers.cookie?.split(';').map(p => p.trim()).find(p => p.startsWith(`${COOKIE}=`));
    const id = part ? part.slice(COOKIE.length + 1) : '';
    return ID_PATTERN.test(id) ? id : null;
  }

  function setCookie(res, id) {
    const secure = res.req?.secure || process.env.NODE_ENV === 'production' ? '; Secure' : '';
    res.append('Set-Cookie', `${COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${8 * 24 * 3600}${secure}`);
  }

  function drop(id) {
    const box = boxes.get(id);
    if (!box) return;
    try { box.db.close(); } catch { /* כבר סגור */ }
    boxes.delete(id);
  }

  function build() {
    const copy = new Database(baseDb.serialize());
    copy.pragma('foreign_keys = ON');
    return copy;
  }

  function boxFor(id) {
    let box = boxes.get(id);
    if (box) {
      boxes.delete(id);
    } else {
      box = { db: build(), gen: randomBytes(8).toString('hex') };
    }
    box.lastUsed = Date.now();
    boxes.set(id, box);
    while (boxes.size > MAX_BOXES) drop(boxes.keys().next().value);
    return box;
  }

  /** אחרי התחברות: ההתחברות נכתבה במסד הבסיס — מעתיקים אותה לעותק של הדפדפן אם כבר קיים */
  function attachLogin(req, res, user, tokenHash) {
    if (!enabled) return;
    let id = readCookie(req);
    if (!id) { id = randomBytes(16).toString('hex'); setCookie(res, id); }
    const box = boxes.get(id);
    if (!box) return; // העותק ייבנה בבקשה הבאה ממסד הבסיס, שכבר כולל את ההתחברות
    const copyRow = (table, where, value) => {
      const row = baseDb.prepare(`SELECT * FROM ${table} WHERE ${where} = ?`).get(value);
      if (!row) return;
      const cols = Object.keys(row);
      box.db.prepare(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`)
        .run(...cols.map(c => row[c]));
    };
    box.db.pragma('foreign_keys = OFF');
    try {
      copyRow('users', 'id', user.id);
      copyRow('sessions', 'token_hash', tokenHash);
      if (box.db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'demo_accounts'").get()) {
        copyRow('demo_accounts', 'user_id', user.id);
      }
    } finally {
      box.db.pragma('foreign_keys = ON');
    }
  }

  /** בוחר לכל בקשה את העותק של הדפדפן */
  function middleware(req, res, next) {
    if (!enabled || !req.path.startsWith('/api') && !req.path.startsWith('/payment-gateway')) return next();
    if (BASE_ONLY.has(req.path)) return next();
    let id = readCookie(req);
    if (!id) { id = randomBytes(16).toString('hex'); setCookie(res, id); }
    if (req.path === '/api/demo/box/reset' && req.method === 'POST') {
      drop(id);
      return res.json({ success: true });
    }
    const box = boxFor(id);
    // מזהה העותק: כשהוא משתנה (עותק חדש), הדפדפן משדר מחדש את השינויים השמורים אצלו
    res.set('X-Demo-Box', box.gen);
    res.set('Cache-Control', 'no-store');
    req.demoBox = id;
    als.run({ db: box.db }, () => next());
  }

  function cleanup() {
    const now = Date.now();
    for (const [id, box] of boxes) if (now - box.lastUsed > IDLE_MS) drop(id);
  }

  return { db, baseDb, enabled, middleware, attachLogin, cleanup, COOKIE, boxCount: () => boxes.size };
}

module.exports = { createSandboxes };
