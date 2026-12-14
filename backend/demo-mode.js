// גרסת ניסיון (דמו) — פועלת רק כש-DEMO_MODE=true.
// קישורי ניסיון חתומים ב-HMAC עם תאריך תפוגה, נתוני דוגמה שמתאפסים כל לילה,
// מיתוג ניטרלי במקום לוגו ושם הסמינר, וחסימת פעולות שלא מתאימות לגרסת ניסיון.
const fs = require('fs');
const path = require('path');
const { createHash, createHmac, randomBytes, timingSafeEqual } = require('crypto');
const { hashPassword, sessionCookie: makeSessionCookie } = require('./auth-utils');

const enabled = String(process.env.DEMO_MODE || '').toLowerCase() === 'true';

// ── המיתוג של גרסת הניסיון: המקום היחיד שצריך לשנות כשהשם הסופי ייקבע ──
const DEMO_BRAND = {
  systemName: process.env.DEMO_SYSTEM_NAME || 'שם המערכת',
  orgName: process.env.DEMO_ORG_NAME || 'הסמינר שלך',
  logoText: 'כאן יופיע הלוגו שלך',
  contactEmail: process.env.DEMO_CONTACT_EMAIL || 'mcpsmartcode@gmail.com',
  company: 'MCP',
  tagline: 'לא רק לפתח, לפתור.'
};

const DEFAULT_LINK_DAYS = 7;
const LINK_COOKIE = 'demo_link';
const DEMO_USER_EMAIL = 'demo@demo.example';
const BLOCKED_MESSAGE = 'פעולה זו אינה זמינה בגרסת הניסיון';

function orgDisplayName(fallback) {
  return enabled ? DEMO_BRAND.orgName : fallback;
}

// משתני סביבה שלא מתאימים לדמו: בלי סליקה אמיתית, בלי מייל, בלי כניסת Google
function applyDemoEnv() {
  if (!enabled) return;
  process.env.PAYMENT_PROVIDER = 'mock';
  for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'GOOGLE_CLIENT_ID', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY']) {
    delete process.env[key];
  }
}

// ── קישורי ניסיון ──
function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(str) {
  return Buffer.from(String(str).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function loadSecret(dataDir) {
  if (process.env.DEMO_LINK_SECRET) return process.env.DEMO_LINK_SECRET;
  const file = path.join(dataDir, 'demo-link-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = randomBytes(32).toString('hex');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  console.warn('[demo] DEMO_LINK_SECRET לא הוגדר — נוצר מפתח מקומי. אם הדיסק מתאפס, הקישורים שכבר נשלחו יפסיקו לעבוד.');
  return secret;
}

function signPayload(secret, payload) {
  return b64url(createHmac('sha256', secret).update(payload).digest());
}

function createLinkToken(secret, { days = DEFAULT_LINK_DAYS, label = '', now = Date.now() } = {}) {
  const safeDays = Math.min(Math.max(Number(days) || DEFAULT_LINK_DAYS, 1), 60);
  const payload = b64url(JSON.stringify({
    e: now + safeDays * 24 * 60 * 60 * 1000,
    i: now,
    l: String(label || '').slice(0, 80),
    n: randomBytes(4).toString('hex')
  }));
  return `${payload}.${signPayload(secret, payload)}`;
}

// מחזיר { valid, expired, expiresAt, label }
function verifyLinkToken(secret, token, now = Date.now()) {
  const [payload, signature] = String(token || '').split('.');
  if (!payload || !signature) return { valid: false };
  const expected = Buffer.from(signPayload(secret, payload));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return { valid: false };
  let data;
  try { data = JSON.parse(fromB64url(payload).toString('utf8')); } catch { return { valid: false }; }
  if (!Number.isFinite(data?.e)) return { valid: false };
  return { valid: true, expired: data.e <= now, expiresAt: new Date(data.e).toISOString(), label: data.l || '' };
}

// שם הסמינר שנשמר בקישור (למשל מהמייל "התרשמות"), בצורה "סמינר ..."
function seminaryNameFromLabel(label) {
  const clean = String(label || '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!clean) return '';
  return /^סמינר/.test(clean) ? clean : `סמינר ${clean}`;
}

function readCookie(req, name) {
  const part = req.headers.cookie?.split(';').map(p => p.trim()).find(p => p.startsWith(`${name}=`));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}

// ── מיתוג: תמונות במקום הלוגו ונייר המכתבים של הסמינר ──
function escapeXml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch]);
}

function logoSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240">
  <rect x="6" y="6" width="228" height="228" rx="28" fill="#f4f7fb" stroke="#7a95b3" stroke-width="4" stroke-dasharray="12 9"/>
  <g fill="none" stroke="#7a95b3" stroke-width="5" stroke-linecap="round" stroke-linejoin="round">
    <rect x="86" y="58" width="68" height="54" rx="8"/><circle cx="106" cy="77" r="7"/><path d="M90 106l18-16 12 10 10-8 20 14"/>
  </g>
  <text x="120" y="152" text-anchor="middle" direction="rtl" font-family="Heebo, Arial, sans-serif" font-size="22" font-weight="700" fill="#2f4a68">כאן יופיע</text>
  <text x="120" y="182" text-anchor="middle" direction="rtl" font-family="Heebo, Arial, sans-serif" font-size="22" font-weight="700" fill="#2f4a68">הלוגו שלך</text>
</svg>`;
}

function letterheadSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="2651" viewBox="0 0 1920 2651">
  <rect width="1920" height="2651" fill="#fafbfc"/>
  <path d="M0 0h70c-40 600 120 1100 60 1700-40 400 120 700 330 951H0z" fill="#8aa1b8" opacity=".55"/>
  <rect x="1460" y="120" width="320" height="200" rx="24" fill="none" stroke="#7a95b3" stroke-width="5" stroke-dasharray="16 12"/>
  <text x="1620" y="210" text-anchor="middle" direction="rtl" font-family="Heebo, Arial, sans-serif" font-size="40" font-weight="700" fill="#2f4a68">כאן יופיע</text>
  <text x="1620" y="262" text-anchor="middle" direction="rtl" font-family="Heebo, Arial, sans-serif" font-size="40" font-weight="700" fill="#2f4a68">הלוגו שלך</text>
  <text x="1780" y="2520" text-anchor="end" direction="rtl" font-family="Heebo, Arial, sans-serif" font-size="34" fill="#5b7088">${escapeXml(DEMO_BRAND.orgName)} · כתובת · טלפון</text>
</svg>`;
}

function pageShell(title, body) {
  return `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeXml(title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Heebo:wght@400;600;800&display=swap" rel="stylesheet">
<style>
  *{box-sizing:border-box} body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
  font-family:Heebo,Arial,sans-serif;background:linear-gradient(160deg,#eef3f9,#dfe8f3);color:#1f2f44;padding:24px}
  .card{background:#fff;max-width:520px;width:100%;border-radius:24px;padding:40px 36px;box-shadow:0 20px 50px rgba(31,47,68,.12);text-align:center}
  .logo{width:120px;height:120px;margin:0 auto 18px;display:block}
  h1{font-size:28px;margin:0 0 10px;font-weight:800} p{font-size:17px;line-height:1.7;margin:0 0 14px;color:#41546b}
  .btn{display:inline-block;margin-top:10px;background:#2f5f8f;color:#fff;text-decoration:none;padding:14px 28px;border-radius:14px;font-weight:600;font-size:17px}
  .btn:hover{background:#244c74} .mcp{margin-top:30px;padding-top:22px;border-top:1px solid #e5ebf2;display:flex;align-items:center;justify-content:center;gap:12px}
  .mcp img{height:42px} .tag{font-weight:600;color:#2f5f8f;font-size:15px} .muted{font-size:14px;color:#7a8a9c}
  label{display:block;text-align:right;font-weight:600;margin:14px 0 6px} input{width:100%;padding:12px;border:1px solid #c9d5e2;border-radius:10px;font:inherit}
  button{margin-top:18px;width:100%;border:0;background:#2f5f8f;color:#fff;padding:14px;border-radius:12px;font:inherit;font-weight:600;cursor:pointer}
  .out{margin-top:18px;text-align:right;word-break:break-all;background:#f3f7fb;border-radius:10px;padding:12px;display:none}
</style></head><body><main class="card">${body}</main></body></html>`;
}

function endedPage(reason) {
  const invalid = reason === 'invalid';
  const mail = `mailto:${DEMO_BRAND.contactEmail}?subject=${encodeURIComponent('המשך שימוש במערכת אחרי תקופת הניסיון')}`;
  return pageShell('תקופת הניסיון הסתיימה', `
  <img class="logo" src="/logo.png" alt="${escapeXml(DEMO_BRAND.logoText)}">
  <h1>${invalid ? 'הקישור אינו תקין' : 'תקופת הניסיון הסתיימה'}</h1>
  <p>${invalid
    ? 'נראה שהקישור לגרסת הניסיון לא הועתק במלואו. אפשר לפתוח שוב את הקישור המקורי, או לפנות אלינו ונשלח קישור חדש.'
    : 'תודה שהתרשמת מ' + escapeXml(DEMO_BRAND.systemName) + '. נשמח להתאים את המערכת בדיוק לצרכים של ' + escapeXml(DEMO_BRAND.orgName) + ', עם הלוגו והנתונים שלכם.'}</p>
  <a class="btn" href="${mail}">ליצירת קשר: ${escapeXml(DEMO_BRAND.contactEmail)}</a>
  <div class="mcp"><img src="/MCP.png" alt="${DEMO_BRAND.company}"><span class="tag">${escapeXml(DEMO_BRAND.tagline)}</span></div>`);
}

function adminPage() {
  return pageShell('יצירת קישור ניסיון', `
  <h1>יצירת קישור ניסיון</h1>
  <p class="muted">הקישור נותן כניסה לגרסת הניסיון עם נתוני דוגמה, ופג תוקף אוטומטית.</p>
  <form id="f">
    <label for="key">מפתח ניהול</label><input id="key" type="password" required autocomplete="off">
    <label for="label">למי הקישור (לא חובה)</label><input id="label" maxlength="80" placeholder="למשל: סמינר בני ברק">
    <label for="days">תוקף בימים</label><input id="days" type="number" min="1" max="60" value="${DEFAULT_LINK_DAYS}">
    <button>יצירת קישור</button>
  </form>
  <div class="out" id="out"></div>
  <script>
  document.getElementById('f').addEventListener('submit', async e => {
    e.preventDefault();
    const out = document.getElementById('out'); out.style.display = 'block'; out.textContent = '...';
    const res = await fetch('/demo-admin/links', { method: 'POST', headers: { 'Content-Type': 'application/json',
      'X-Demo-Admin-Key': document.getElementById('key').value },
      body: JSON.stringify({ label: document.getElementById('label').value, days: Number(document.getElementById('days').value) }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { out.textContent = data.error || 'שגיאה'; return; }
    out.innerHTML = '';
    const a = document.createElement('a'); a.href = data.url; a.textContent = data.url;
    const p = document.createElement('p'); p.className = 'muted';
    p.textContent = 'בתוקף עד ' + new Date(data.expires_at).toLocaleString('he-IL');
    out.append(a, p);
    navigator.clipboard?.writeText(data.url).then(() => { p.textContent += ' · הקישור הועתק'; }).catch(() => {});
  });
  </script>`);
}

// פעולות שחסומות בדמו: ניהול משתמשות ותפקידים, גיבוי ושחזור, איפוס מסד, התראות Push
function isBlockedInDemo(method, apiPath) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return false;
  return /^\/(?:users|roles|permissions|admin|backups|push)(?:\/|$)/.test(apiPath);
}

function ensureDemoUser(db) {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO_USER_EMAIL);
  if (existing) return existing.id;
  const { salt, hash } = hashPassword(randomBytes(24).toString('hex'));
  return db.prepare(`INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
    VALUES (?, ?, ?, ?, 'admin', 1, ?)`).run('מנהלת (גרסת ניסיון)', DEMO_USER_EMAIL, salt, hash, new Date().toISOString()).lastInsertRowid;
}

function register(app, { db, dataDir, secureCookies, onLogin }) {
  if (!enabled) {
    app.get('/api/public/brand', (_req, res) => res.json({ demo: false }));
    return;
  }
  const secret = loadSecret(dataDir);
  const adminKey = process.env.DEMO_ADMIN_KEY || '';
  const secureFlag = () => (secureCookies() ? '; Secure' : '');

  function startSession(res, expiresAtIso) {
    const userId = ensureDemoUser(db);
    const token = randomBytes(32).toString('hex');
    db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
      .run(createHash('sha256').update(token).digest('hex'), userId, expiresAtIso);
    res.append('Set-Cookie', makeSessionCookie(token, false, secureCookies()));
    onLogin?.(userId);
    return token;
  }

  function sessionIsValid(req) {
    const token = readCookie(req, 'studio_session');
    if (!token) return false;
    return Boolean(db.prepare('SELECT 1 FROM sessions WHERE token_hash = ? AND expires_at > ?')
      .get(createHash('sha256').update(token).digest('hex'), new Date().toISOString()));
  }

  const svg = body => (_req, res) => {
    res.set('Content-Type', 'image/svg+xml; charset=utf-8').set('Cache-Control', 'no-cache').send(body);
  };
  app.get(['/logo.png', '/favicon.ico', '/assets/logo.png'], svg(logoSvg()));
  app.get(['/blank-background.png', '/blank.png', `/${encodeURIComponent('בלנק בלי חותמת.png')}`], svg(letterheadSvg()));

  app.get('/try/:token', (req, res) => {
    const link = verifyLinkToken(secret, req.params.token);
    if (!link.valid) return res.redirect(302, '/demo-ended?reason=invalid');
    if (link.expired) return res.redirect(302, '/demo-ended');
    startSession(res, link.expiresAt);
    const maxAge = Math.max(0, Math.floor((Date.parse(link.expiresAt) - Date.now()) / 1000));
    res.append('Set-Cookie', `${LINK_COOKIE}=${req.params.token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secureFlag()}`);
    res.set('Cache-Control', 'no-store').redirect(302, '/');
  });

  app.get('/demo-ended', (req, res) => {
    res.set('Cache-Control', 'no-store').type('html').send(endedPage(req.query.reason));
  });

  app.get('/demo-admin', (_req, res) => {
    if (!adminKey) return res.status(404).type('html').send(pageShell('לא זמין', '<h1>לא זמין</h1><p>יש להגדיר DEMO_ADMIN_KEY בשרת.</p>'));
    res.type('html').send(adminPage());
  });

  app.post('/demo-admin/links', (req, res) => {
    const given = Buffer.from(String(req.get('x-demo-admin-key') || ''));
    const expected = Buffer.from(adminKey);
    if (!adminKey || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      return res.status(403).json({ error: 'מפתח הניהול שגוי' });
    }
    const token = createLinkToken(secret, { days: req.body?.days, label: req.body?.label });
    const base = (process.env.APP_ORIGIN || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
    res.json({ url: `${base}/try/${token}`, expires_at: verifyLinkToken(secret, token).expiresAt });
  });

  app.get('/api/public/brand', (req, res) => {
    const link = verifyLinkToken(secret, readCookie(req, LINK_COOKIE));
    const seminary = link.valid ? seminaryNameFromLabel(link.label) : '';
    res.set('Cache-Control', 'no-store').json({
      demo: true,
      systemName: DEMO_BRAND.systemName,
      orgName: seminary || DEMO_BRAND.orgName,
      logoText: DEMO_BRAND.logoText,
      contactEmail: DEMO_BRAND.contactEmail,
      tagline: DEMO_BRAND.tagline,
      expiresAt: link.valid && !link.expired ? link.expiresAt : null
    });
  });

  // לפני בדיקת ההתחברות: חסימת פעולות שאינן מתאימות לדמו,
  // וחידוש session מקישור הניסיון (למשל אחרי הפעלה מחדש של השרת שבה ה-sessions נמחקו)
  app.use('/api', (req, res, next) => {
    if (req.path === '/auth/login' || req.path === '/auth/google') return res.status(403).json({ error: BLOCKED_MESSAGE });
    if (isBlockedInDemo(req.method, req.path)) return res.status(403).json({ error: BLOCKED_MESSAGE });
    const link = verifyLinkToken(secret, readCookie(req, LINK_COOKIE));
    // הברכה בדף הבית ("שלום, ...") מציגה את שם הסמינר מהקישור במקום שם המשתמשת המשותפת
    if (link.valid && !link.expired && seminaryNameFromLabel(link.label)) {
      res.locals.demoDisplayName = seminaryNameFromLabel(link.label);
    }
    if (req.path.startsWith('/public/') || sessionIsValid(req)) return next();
    if (!link.valid || link.expired) return next();
    const token = startSession(res, link.expiresAt);
    const others = (req.headers.cookie || '').split(';').map(p => p.trim()).filter(p => p && !p.startsWith('studio_session='));
    req.headers.cookie = [...others, `studio_session=${token}`].join('; ');
    next();
  });
}

module.exports = {
  enabled,
  DEMO_BRAND,
  orgDisplayName,
  applyDemoEnv,
  createLinkToken,
  verifyLinkToken,
  isBlockedInDemo,
  register,
  ensureDemoUser,
  seminaryNameFromLabel,
  BLOCKED_MESSAGE
};
