// בקשות אישורים: "אישור אחר" שהתלמידה מפרטת, ונוסח ערוך שהמזכירות קובעת לפני ההפקה

const OTHER_TYPE_KIND = 'other';
const MAX_REQUESTED_TYPE = 300;
const MIN_REQUESTED_TYPE = 5;
const MAX_CUSTOM_TITLE = 80;
const MAX_CUSTOM_BODY = 4000;
const EDITABLE_STATUSES = ['pending', 'approved'];

const OTHER_TYPE_NAME = 'אישור אחר';
const OTHER_TYPE_TEMPLATE = 'לכל המעוניין,\n\nהננו לאשר כי התלמידה {{שם}}, ת.ז. {{תז}},\nלומדת במוסדנו במסלול {{מסלול}} בשנת הלימודים {{שנה}}.\n\nבברכה,\nההנהלה';

// סוג האישור "אחר" נשמר כסוג נסתר: בקשה צריכה סוג, אבל הוא לא מופיע ברשימות הבחירה
function initializeApprovalRequestsSchema(db) {
  const cols = db.prepare('PRAGMA table_info(approval_requests)').all().map(c => c.name);
  if (!cols.includes('requested_type')) db.exec("ALTER TABLE approval_requests ADD COLUMN requested_type TEXT NOT NULL DEFAULT ''");
  if (!cols.includes('custom_title')) db.exec('ALTER TABLE approval_requests ADD COLUMN custom_title TEXT');
  if (!cols.includes('custom_body')) db.exec('ALTER TABLE approval_requests ADD COLUMN custom_body TEXT');

  if (!db.prepare('SELECT id FROM approval_types WHERE type = ?').get(OTHER_TYPE_KIND)) {
    db.prepare('INSERT INTO approval_types (name, template, signature, type) VALUES (?, ?, ?, ?)')
      .run(OTHER_TYPE_NAME, OTHER_TYPE_TEMPLATE, 'principal', OTHER_TYPE_KIND);
  }
}

function getOtherTypeId(db) {
  return db.prepare('SELECT id FROM approval_types WHERE type = ?').get(OTHER_TYPE_KIND)?.id || null;
}

function isOtherType(type) {
  return type?.type === OTHER_TYPE_KIND;
}

function cleanRequestedType(value) {
  return String(value ?? '').trim().slice(0, MAX_REQUESTED_TYPE);
}

function validateRequestedType(value) {
  if (value.length < MIN_REQUESTED_TYPE) return 'יש לפרט איזה אישור בדיוק צריך';
  return null;
}

function canEditContent(status) {
  return EDITABLE_STATUSES.includes(status);
}

// שדה ריק מחזיר את האישור לנוסח של סוג האישור
function cleanContent(body) {
  const title = String(body?.title ?? '').trim();
  const text = String(body?.body ?? '').replace(/\r\n/g, '\n').trim();
  if (title.length > MAX_CUSTOM_TITLE) return { error: `הכותרת ארוכה מדי (עד ${MAX_CUSTOM_TITLE} תווים)` };
  if (text.length > MAX_CUSTOM_BODY) return { error: `הנוסח ארוך מדי (עד ${MAX_CUSTOM_BODY} תווים)` };
  return { title: title || null, body: text || null };
}

module.exports = {
  OTHER_TYPE_KIND,
  initializeApprovalRequestsSchema,
  getOtherTypeId,
  isOtherType,
  cleanRequestedType,
  validateRequestedType,
  canEditContent,
  cleanContent,
};
