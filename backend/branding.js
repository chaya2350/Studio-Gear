// כל מה שייחודי לסמינר אחד: שם, לוגו, נייר מכתבים, קבצי דוגמה, מפת חדרים (ובהמשך גם קוד מותאם, כמו ייבוא Excel).
// כל סמינר הוא תיקייה תחת seminars/, כך שאותו קוד משרת כל סמינר וגם את הדמו.
//   SEMINAR=gur                  → seminars/gur
//   בלי SEMINAR                  → הסמינר היחיד בריפו (מלבד example), או example
//   SEMINAR_DIR=/path/to/folder  → תיקייה של סמינר שנמצאת במקום אחר
const fs = require('fs');
const path = require('path');

const REQUIRED = ['name', 'shortName', 'fullName', 'institutionCode', 'principalSignoff'];

const SEMINARS_ROOT = path.join(__dirname, '..', 'seminars');

// בלי SEMINAR: אם יש בריפו סמינר אחד מלבד example (כמו בריפו של גור או של הדמו), הוא נבחר. אחרת example
function defaultSeminar(seminarsRoot = SEMINARS_ROOT) {
  const names = fs.existsSync(seminarsRoot)
    ? fs.readdirSync(seminarsRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name !== 'example' && fs.existsSync(path.join(seminarsRoot, entry.name, 'seminar.json')))
      .map((entry) => entry.name)
    : [];
  return names.length === 1 ? names[0] : 'example';
}

function resolveBrandingDir(env = process.env, seminarsRoot = SEMINARS_ROOT) {
  if (env.SEMINAR_DIR) return path.resolve(env.SEMINAR_DIR);
  const name = String(env.SEMINAR || defaultSeminar(seminarsRoot)).trim();
  if (!/^[a-z0-9-]+$/i.test(name)) throw new Error(`SEMINAR לא תקין: ${name}`);
  return path.join(seminarsRoot, name);
}

function loadBranding(env = process.env, seminarsRoot = SEMINARS_ROOT) {
  const dir = resolveBrandingDir(env, seminarsRoot);
  const file = path.join(dir, 'seminar.json');
  if (!fs.existsSync(file)) throw new Error(`לא נמצא קובץ הגדרות סמינר: ${file}`);
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const key of REQUIRED) {
    if (typeof config[key] !== 'string' || !config[key].trim()) throw new Error(`בקובץ ההגדרות של הסמינר חסר "${key}"`);
  }
  const roomsFile = path.join(dir, 'rooms.js');
  const rooms = fs.existsSync(roomsFile) ? require(roomsFile).DEFAULT_ROOMS : [];
  return {
    dir,
    publicDir: path.join(dir, 'public'),
    name: config.name,
    shortName: config.shortName,
    fullName: config.fullName,
    institutionCode: config.institutionCode,
    principalSignoff: config.principalSignoff,
    samples: Array.isArray(config.samples) ? config.samples : [],
    rooms
  };
}

// קוד ייחודי לסמינר בצד השרת: seminars/<שם>/server/index.js, אם קיים.
// כך ריפו של סמינר (או הדמו) מוסיף התנהגות משלו בלי לשנות את הקוד המשותף, ועדכונים מהבסיס לא מתנגשים בו.
// כל הפונקציות לא חובה:
//   wrapDatabase(baseDb, { app })          → מסד אחר לבקשות (למשל עותק לכל דפדפן). מוחזר db
//   registerPublicRoutes(app, ctx)         → נתיבים לפני ההתחברות (נרשמים לפני /api/auth/login)
//   registerAuthenticatedRoutes(app, ctx)  → middleware ונתיבים אחרי ההתחברות
//   onLogin(req, res, user, tokenHash)     → אחרי יצירת חיבור
//   userInfo(user)                         → שדות נוספים למשתמשת המחוברת
//   publicInfo()                           → שדות נוספים ל-/api/branding (למשל פרטי כניסה ממולאים)
//   paymentGatewayPage(link, seminarName)  → דף בדיקה אחר לשער התשלום
//   onReady(ctx)                           → אחרי שהשרת מוכן (למשל טעינת נתוני דוגמה)
const HOOK_NAMES = ['wrapDatabase', 'registerPublicRoutes', 'registerAuthenticatedRoutes', 'onLogin', 'userInfo', 'publicInfo', 'paymentGatewayPage', 'onReady'];

function loadSeminarHooks(branding) {
  const file = path.join(branding.dir, 'server', 'index.js');
  if (!fs.existsSync(file)) return {};
  const hooks = require(file);
  const unknown = Object.keys(hooks).filter((name) => !HOOK_NAMES.includes(name));
  if (unknown.length) throw new Error(`פונקציות לא מוכרות ב-${file}: ${unknown.join(', ')}`);
  return hooks;
}

// מה שהממשק צריך לדעת (ציבורי, בלי נתיבים בשרת)
function publicBranding(branding, hooks = {}) {
  return {
    name: branding.name,
    shortName: branding.shortName,
    fullName: branding.fullName,
    samples: branding.samples,
    ...(hooks.publicInfo ? hooks.publicInfo() : {})
  };
}

let cached = null;
function getBranding() {
  if (!cached) cached = loadBranding();
  return cached;
}

let cachedHooks = null;
function getSeminarHooks() {
  if (!cachedHooks) cachedHooks = loadSeminarHooks(getBranding());
  return cachedHooks;
}

module.exports = { loadBranding, getBranding, resolveBrandingDir, defaultSeminar, publicBranding, loadSeminarHooks, getSeminarHooks, HOOK_NAMES };
