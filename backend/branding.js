// כל מה שייחודי לסמינר אחד: שם, לוגו, נייר מכתבים, קבצי דוגמה, מפת חדרים (ובהמשך גם קוד מותאם, כמו ייבוא Excel).
// כל סמינר הוא תיקייה תחת seminars/, כך שאותו קוד משרת כל סמינר וגם את הדמו.
//   SEMINAR=gur    (ברירת המחדל) → seminars/gur
//   SEMINAR=demo                 → seminars/demo
//   SEMINAR_DIR=/path/to/folder  → תיקייה של סמינר שנמצאת במקום אחר
const fs = require('fs');
const path = require('path');

const REQUIRED = ['name', 'shortName', 'fullName', 'institutionCode', 'principalSignoff'];

function resolveBrandingDir(env = process.env) {
  if (env.SEMINAR_DIR) return path.resolve(env.SEMINAR_DIR);
  const name = String(env.SEMINAR || 'gur').trim();
  if (!/^[a-z0-9-]+$/i.test(name)) throw new Error(`SEMINAR לא תקין: ${name}`);
  return path.join(__dirname, '..', 'seminars', name);
}

function loadBranding(env = process.env) {
  const dir = resolveBrandingDir(env);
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

const isDemoMode = (env = process.env) => ['1', 'true'].includes(String(env.DEMO_MODE || '').toLowerCase());

// מה שהממשק צריך לדעת (ציבורי, בלי נתיבים בשרת)
function publicBranding(branding, demo = isDemoMode()) {
  const info = {
    name: branding.name,
    shortName: branding.shortName,
    fullName: branding.fullName,
    samples: branding.samples,
    demo
  };
  // בדמו פרטי הכניסה של משתמשת הדמו גלויים לכולם וממולאים מראש במסך הכניסה
  if (demo) {
    const { DEMO_EMAIL, DEMO_PASSWORD } = require('./demo-seed');
    info.demoLogin = { email: DEMO_EMAIL, password: DEMO_PASSWORD };
  }
  return info;
}

let cached = null;
function getBranding() {
  if (!cached) cached = loadBranding();
  return cached;
}

module.exports = { loadBranding, getBranding, resolveBrandingDir, publicBranding, isDemoMode };
