// חתימות ובלאנק רקע לאישורים.
// החותמות (מנהלת, מזכירה, מורה וכל תפקיד אחר) נשמרות בטבלה approval_signers,
// וכל סוג אישור בוחר אילו חתימות יופיעו בתחתיתו (signer_ids) ואם יש לו רקע משלו (background_file).
// קובצי התמונות עצמם נשמרים בתיקיית הנתונים ולא ב-git, ומוגשים רק דרך נתיב מאומת.

const crypto = require('node:crypto');

const LEGACY_SIGNERS = [
  { key: 'principal', title: 'המנהלת' },
  { key: 'secretary', title: 'המזכירות' },
];

const IMAGE_TYPES = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
};

const MAX_SIGNER_TITLE = 60;

function initializeApprovalAssetsSchema(db, legacyFileExists = () => false) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS approval_signers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      file TEXT,
      legacy_key TEXT UNIQUE,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  const typeCols = db.prepare('PRAGMA table_info(approval_types)').all().map(c => c.name);
  if (!typeCols.includes('signer_ids')) db.exec('ALTER TABLE approval_types ADD COLUMN signer_ids TEXT');
  if (!typeCols.includes('background_file')) db.exec('ALTER TABLE approval_types ADD COLUMN background_file TEXT');

  // החתימות שהיו קבועות בקוד (principal.png / secretary.png) הופכות לשתי חותמות רגילות ברשימה
  const insertLegacy = db.prepare('INSERT OR IGNORE INTO approval_signers (title, file, legacy_key) VALUES (?, ?, ?)');
  const signerCount = db.prepare('SELECT COUNT(*) AS c FROM approval_signers').get().c;
  if (signerCount === 0) {
    for (const { key, title } of LEGACY_SIGNERS) {
      insertLegacy.run(title, legacyFileExists(`${key}.png`) ? `${key}.png` : null, key);
    }
  }

  // קובץ חתימה ישן (principal.png / secretary.png) שהונח בתיקייה אחרי ההפעלה הראשונה
  // מתחבר לחותמת שלו, כל עוד לא הועלתה לה תמונה מתוך המערכת
  const missingImage = db.prepare('SELECT id, legacy_key FROM approval_signers WHERE legacy_key IS NOT NULL AND file IS NULL').all();
  const attachLegacy = db.prepare('UPDATE approval_signers SET file = ? WHERE id = ?');
  for (const row of missingImage) {
    if (legacyFileExists(`${row.legacy_key}.png`)) attachLegacy.run(`${row.legacy_key}.png`, row.id);
  }

  // סוגי אישורים קיימים ממשיכים להדפיס את אותה חתימה שהייתה מוגדרת להם
  const legacyIds = Object.fromEntries(
    db.prepare('SELECT id, legacy_key FROM approval_signers WHERE legacy_key IS NOT NULL').all()
      .map(row => [row.legacy_key, row.id])
  );
  const pending = db.prepare('SELECT id, signature FROM approval_types WHERE signer_ids IS NULL').all();
  const setIds = db.prepare('UPDATE approval_types SET signer_ids = ? WHERE id = ?');
  for (const row of pending) {
    const id = legacyIds[row.signature] ?? legacyIds.principal;
    setIds.run(JSON.stringify(id ? [id] : []), row.id);
  }
}

function parseIds(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// מחזיר רשימת מזהי חותמות תקינה: רק כאלה שקיימים, בלי כפילויות, בסדר שנבחר
function normalizeSignerIds(db, value) {
  const existing = new Set(db.prepare('SELECT id FROM approval_signers').all().map(r => r.id));
  const result = [];
  for (const raw of parseIds(value)) {
    const id = Number(raw);
    if (Number.isInteger(id) && existing.has(id) && !result.includes(id)) result.push(id);
  }
  return result;
}

function fileVersion(file) {
  return file ? crypto.createHash('sha1').update(file).digest('hex').slice(0, 10) : '';
}

function signerToJson(row) {
  return {
    id: row.id,
    title: row.title,
    has_image: Boolean(row.file),
    image_url: row.file ? `/api/approval-signers/${row.id}/image?v=${fileVersion(row.file)}` : null,
  };
}

function listSigners(db) {
  return db.prepare('SELECT * FROM approval_signers ORDER BY id').all().map(signerToJson);
}

function approvalTypeToJson(row, signersById) {
  const signerIds = parseIds(row.signer_ids).filter(id => signersById.has(id));
  const { background_file: backgroundFile, signer_ids: _ignored, ...rest } = row;
  return {
    ...rest,
    signer_ids: signerIds,
    signers: signerIds.map(id => signersById.get(id)),
    has_background: Boolean(backgroundFile),
    background_url: backgroundFile
      ? `/api/approval-types/${row.id}/background?v=${fileVersion(backgroundFile)}`
      : null,
  };
}

function listApprovalTypes(db) {
  const signersById = new Map(listSigners(db).map(s => [s.id, s]));
  return db.prepare("SELECT * FROM approval_types WHERE type != 'other' ORDER BY id").all()
    .map(row => approvalTypeToJson(row, signersById));
}

// עמודת signature הישנה נשמרת לטובת תאימות: היא מקבלת את התפקיד הישן של החותמת הראשונה, אם יש
function legacySignatureFor(db, signerIds) {
  if (!signerIds.length) return 'principal';
  const row = db.prepare('SELECT legacy_key FROM approval_signers WHERE id = ?').get(signerIds[0]);
  return row?.legacy_key || 'principal';
}

function cleanSignerTitle(value) {
  const title = String(value ?? '').trim();
  if (!title) return { error: 'יש לכתוב את שם החותמת או התפקיד' };
  if (title.length > MAX_SIGNER_TITLE) return { error: `שם החותמת ארוך מדי (עד ${MAX_SIGNER_TITLE} תווים)` };
  return { title };
}

function createSigner(db, title, file) {
  const result = db.prepare('INSERT INTO approval_signers (title, file) VALUES (?, ?)').run(title, file || null);
  return signerToJson(db.prepare('SELECT * FROM approval_signers WHERE id = ?').get(result.lastInsertRowid));
}

// מעדכן שם ו/או קובץ. מחזיר את הקובץ הקודם כדי שאפשר יהיה למחוק אותו מהדיסק
function updateSigner(db, id, { title, file }) {
  const row = db.prepare('SELECT * FROM approval_signers WHERE id = ?').get(id);
  if (!row) return null;
  const nextTitle = title ?? row.title;
  const nextFile = file ?? row.file;
  db.prepare('UPDATE approval_signers SET title = ?, file = ? WHERE id = ?').run(nextTitle, nextFile, id);
  return {
    signer: signerToJson({ ...row, title: nextTitle, file: nextFile }),
    previousFile: file && row.file !== file ? row.file : null,
  };
}

// מוחק חותמת ומוריד אותה מכל סוגי האישורים שבחרו בה
function deleteSigner(db, id) {
  const row = db.prepare('SELECT * FROM approval_signers WHERE id = ?').get(id);
  if (!row) return null;
  db.transaction(() => {
    db.prepare('DELETE FROM approval_signers WHERE id = ?').run(id);
    const types = db.prepare('SELECT id, signer_ids FROM approval_types').all();
    const update = db.prepare('UPDATE approval_types SET signer_ids = ? WHERE id = ?');
    for (const type of types) {
      const ids = parseIds(type.signer_ids);
      if (ids.includes(id)) update.run(JSON.stringify(ids.filter(x => x !== id)), type.id);
    }
  })();
  return { file: row.file };
}

function getSignerFile(db, id) {
  return db.prepare('SELECT file FROM approval_signers WHERE id = ?').get(id)?.file || null;
}

function setTypeBackground(db, typeId, file) {
  const row = db.prepare('SELECT background_file FROM approval_types WHERE id = ?').get(typeId);
  if (!row) return null;
  db.prepare('UPDATE approval_types SET background_file = ? WHERE id = ?').run(file || null, typeId);
  return { previousFile: row.background_file || null };
}

function getTypeBackgroundFile(db, typeId) {
  return db.prepare('SELECT background_file FROM approval_types WHERE id = ?').get(typeId)?.background_file || null;
}

// בודק לפי תוכן הקובץ (ולא רק לפי מה שהדפדפן הצהיר) שזו באמת תמונת PNG, JPEG או WebP
function detectImageExtension(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}

function randomImageName(prefix, extension) {
  return `${prefix}-${crypto.randomBytes(16).toString('hex')}${extension}`;
}

// שם קובץ שמור תקין: רק אותיות, ספרות ומקפים, בלי תיקיות
function isSafeStoredName(file) {
  return typeof file === 'string' && /^[A-Za-z0-9-]+\.(png|jpg|webp)$/.test(file);
}

module.exports = {
  IMAGE_TYPES,
  initializeApprovalAssetsSchema,
  normalizeSignerIds,
  listSigners,
  listApprovalTypes,
  legacySignatureFor,
  cleanSignerTitle,
  createSigner,
  updateSigner,
  deleteSigner,
  getSignerFile,
  setTypeBackground,
  getTypeBackgroundFile,
  detectImageExtension,
  randomImageName,
  isSafeStoredName,
};
