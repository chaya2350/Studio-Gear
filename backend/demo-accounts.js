// משתמשי דמו לשבוע: רק בעלת המערכת יוצרת אותם, וכל סיסמה תקפה 7 ימים.
// כשהתוקף נגמר, הכניסה נחסמת והממשק מציג מסך "תם זמן ההתנסות" עם פרטי קשר.
const fs = require('fs');
const path = require('path');
const { randomBytes, randomInt } = require('crypto');
const { hashPassword, verifyPassword } = require('./auth-utils');

const TRIAL_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const CONTACT_EMAIL = process.env.DEMO_CONTACT_EMAIL || 'mcpsmartcode@gmail.com';
const OWNER_EMAIL = (process.env.DEMO_OWNER_EMAIL || 'owner@demo.example').trim().toLowerCase();
const EXPIRED_CODE = 'demo_expired';

// פעולות שמותרות רק לבעלת המערכת: ניהול משתמשות, תפקידים והרשאות, גיבויים ואיפוס מסד
const OWNER_ONLY = [
  { pattern: /^\/(?:users|roles|permissions)(?:\/|$)/, writeOnly: true },
  { pattern: /^\/backups(?:\/|$)/, writeOnly: false },
  { pattern: /^\/admin\/reset-database$/, writeOnly: false },
];

function initializeDemoAccounts(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS demo_accounts (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);
}

function isOwner(user) {
  return Boolean(user?.email) && String(user.email).toLowerCase() === OWNER_EMAIL;
}

function getDemoAccount(db, userId) {
  return db.prepare('SELECT user_id, expires_at FROM demo_accounts WHERE user_id = ?').get(userId) || null;
}

function isExpired(db, userId, now = Date.now()) {
  const account = getDemoAccount(db, userId);
  return Boolean(account) && Date.parse(account.expires_at) <= now;
}

function generatePassword() {
  // בלי תווים שקל לבלבל ביניהם (0/O, 1/l)
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 12; i++) out += alphabet[randomInt(alphabet.length)];
  return out;
}

// יוצרת את חשבון הבעלים בפעם הראשונה. הסיסמה נלקחת מ-DEMO_OWNER_PASSWORD,
// ואם לא הוגדרה, נוצרת סיסמה אקראית ונשמרת בקובץ בתיקיית הנתונים.
function ensureOwner(db, dataDir) {
  const existing = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(OWNER_EMAIL);
  if (existing) return { id: existing.id, created: false };
  let password = process.env.DEMO_OWNER_PASSWORD || '';
  let passwordFile = null;
  if (!password) {
    password = generatePassword();
    passwordFile = path.join(dataDir, 'demo-owner-password.txt');
    fs.writeFileSync(passwordFile, `כניסת בעלת המערכת לדמו\nאימייל: ${OWNER_EMAIL}\nסיסמה: ${password}\n`, { mode: 0o600 });
  }
  const { salt, hash } = hashPassword(password);
  const id = db.prepare(`INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
    VALUES (?, ?, ?, ?, 'admin', 1, ?)`).run('בעלת המערכת', OWNER_EMAIL, salt, hash, new Date().toISOString()).lastInsertRowid;
  return { id, created: true, passwordFile };
}

function expiredResponse(res) {
  return res.status(403).json({
    error: 'תם זמן ההתנסות במערכת',
    code: EXPIRED_CODE,
    contact_email: CONTACT_EMAIL
  });
}

function accountRow(row, now = Date.now()) {
  const msLeft = Date.parse(row.expires_at) - now;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    note: row.note,
    created_at: row.created_at,
    expires_at: row.expires_at,
    expired: msLeft <= 0,
    days_left: Math.max(0, Math.ceil(msLeft / DAY_MS))
  };
}

function registerDemoAccounts(app, { db, dataDir }) {
  initializeDemoAccounts(db);
  const owner = ensureOwner(db, dataDir);
  if (owner.created) {
    console.log(`[demo] נוצר חשבון בעלת המערכת: ${OWNER_EMAIL}`
      + (owner.passwordFile ? ` (הסיסמה נשמרה ב-${owner.passwordFile})` : ''));
  }

  // כניסה עם סיסמה של משתמש דמו שפג תוקפו: מחזירים קוד שהממשק מציג כמסך סיום
  app.post('/api/auth/login', (req, res, next) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = req.body?.password;
    if (!email || typeof password !== 'string') return next();
    const user = db.prepare('SELECT id, password_salt, password_hash FROM users WHERE email = ? COLLATE NOCASE AND active = 1').get(email);
    if (user && isExpired(db, user.id) && verifyPassword(password, user.password_salt, user.password_hash)) {
      return expiredResponse(res);
    }
    next();
  });

  app.get('/api/public/demo-info', (_req, res) => {
    res.json({ contact_email: CONTACT_EMAIL, trial_days: TRIAL_DAYS });
  });
}

// רץ אחרי authenticate על כל /api
function demoAccessGuard(db) {
  return (req, res, next) => {
    if (!req.user) return next();
    // החיבור נשאר, כך שגם אחרי רענון הדף מוצג מסך סיום ההתנסות. כל בקשה נחסמת
    if (isExpired(db, req.user.id) && req.path !== '/auth/logout') return expiredResponse(res);
    // משתמש שהוסר במסד הבסיס מנותק גם מהעותק של הדפדפן
    if (!db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(req.user.id)) {
      return res.status(401).json({ error: 'פג תוקף ההתחברות, יש להתחבר מחדש' });
    }
    if (!isOwner(req.user)) {
      const write = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
      if (OWNER_ONLY.some(rule => rule.pattern.test(req.path) && (write || !rule.writeOnly))) {
        return res.status(403).json({ error: 'בגרסת הדמו רק בעלת המערכת יכולה לבצע פעולה זו' });
      }
    }
    next();
  };
}

// נקודות הקצה לניהול משתמשי הדמו. נרשמות אחרי authenticate
function registerDemoAccountRoutes(app, { db }) {
  const requireOwner = (req, res, next) => isOwner(req.user)
    ? next()
    : res.status(403).json({ error: 'רק בעלת המערכת יכולה לנהל משתמשי דמו' });

  const listRows = () => db.prepare(`
    SELECT u.id, u.name, u.email, d.note, d.created_at, d.expires_at
    FROM demo_accounts d JOIN users u ON u.id = d.user_id
    WHERE u.active = 1
    ORDER BY d.expires_at DESC
  `).all().map(row => accountRow(row));

  app.get('/api/demo-accounts', requireOwner, (_req, res) => res.json(listRows()));

  app.post('/api/demo-accounts', requireOwner, (req, res) => {
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
    const note = String(req.body?.note || '').trim().slice(0, 200);
    if (!name) return res.status(400).json({ error: 'יש להזין שם' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'כתובת האימייל אינה תקינה' });
    if (db.prepare('SELECT 1 FROM users WHERE email = ? COLLATE NOCASE').get(email)) {
      return res.status(409).json({ error: 'כבר קיים משתמש עם האימייל הזה' });
    }
    const password = generatePassword();
    const { salt, hash } = hashPassword(password);
    const expiresAt = new Date(Date.now() + TRIAL_DAYS * DAY_MS).toISOString();
    const userId = db.transaction(() => {
      const id = db.prepare(`INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
        VALUES (?, ?, ?, ?, 'admin', 1, ?)`).run(name, email, salt, hash, new Date().toISOString()).lastInsertRowid;
      db.prepare('INSERT INTO demo_accounts (user_id, expires_at, note) VALUES (?, ?, ?)').run(id, expiresAt, note);
      return id;
    })();
    const row = listRows().find(r => r.id === userId);
    res.status(201).json({ ...row, password });
  });

  // סיסמה חדשה ושבוע חדש מהיום
  app.post('/api/demo-accounts/:id/renew', requireOwner, (req, res) => {
    const id = Number(req.params.id);
    if (!getDemoAccount(db, id)) return res.status(404).json({ error: 'משתמש הדמו לא נמצא' });
    const password = generatePassword();
    const { salt, hash } = hashPassword(password);
    const expiresAt = new Date(Date.now() + TRIAL_DAYS * DAY_MS).toISOString();
    db.transaction(() => {
      db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, id);
      db.prepare('UPDATE demo_accounts SET expires_at = ? WHERE user_id = ?').run(expiresAt, id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
    })();
    res.json({ ...listRows().find(r => r.id === id), password });
  });

  // סיום ההתנסות מיד
  app.post('/api/demo-accounts/:id/expire', requireOwner, (req, res) => {
    const id = Number(req.params.id);
    if (!getDemoAccount(db, id)) return res.status(404).json({ error: 'משתמש הדמו לא נמצא' });
    // החיבורים הפתוחים נשארים, כדי שבפעולה הבאה יוצג להם מסך סיום ההתנסות
    db.prepare('UPDATE demo_accounts SET expires_at = ? WHERE user_id = ?').run(new Date().toISOString(), id);
    res.json(listRows().find(r => r.id === id));
  });

  app.delete('/api/demo-accounts/:id', requireOwner, (req, res) => {
    const id = Number(req.params.id);
    if (!getDemoAccount(db, id)) return res.status(404).json({ error: 'משתמש הדמו לא נמצא' });
    db.transaction(() => {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
      db.prepare('DELETE FROM demo_accounts WHERE user_id = ?').run(id);
      db.prepare('UPDATE users SET active = 0 WHERE id = ?').run(id);
    })();
    res.json({ success: true });
  });
}

function demoUserInfo(db, user) {
  const account = getDemoAccount(db, user.id);
  return {
    is_demo_owner: isOwner(user),
    demo_expires_at: account ? account.expires_at : null
  };
}

module.exports = {
  CONTACT_EMAIL,
  EXPIRED_CODE,
  OWNER_EMAIL,
  TRIAL_DAYS,
  demoAccessGuard,
  demoUserInfo,
  generatePassword,
  initializeDemoAccounts,
  isExpired,
  isOwner,
  registerDemoAccountRoutes,
  registerDemoAccounts
};
