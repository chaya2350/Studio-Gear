require('dotenv').config();
const fs = require('fs');
const express = require('express');
const cors = require('cors');
const path = require('path');
const Database = require('better-sqlite3');
const cron = require('node-cron');
const bwipjs = require('bwip-js');
const multer = require('multer');
const XLSX = require('xlsx');
const { createLoginRateLimiter } = require('./login-rate-limit');
const { getBranding, publicBranding, getSeminarHooks } = require('./branding');
const branding = getBranding();
// Seminar-specific server code (seminars/<name>/server/index.js), if the seminar has any
const seminarHooks = getSeminarHooks();
const { createHash, randomBytes } = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const { hashPassword, verifyPassword, initializeAuthSchema, sessionCookie: makeSessionCookie, SESSION_SECONDS } = require('./auth-utils');
const { parseCalendarWorkbook } = require('./calendar-import');
const { addIsraeliHolidays, getSchoolHoliday } = require('./calendar-holidays');
const { graduateYearFor } = require('./graduate-year');
const { buildStudentUpdateNotice } = require('./student-update-notice');
const {
  parseStudentWorkbook, normalizeBirthDate, normalizeHebrewBirthDate, normalizeIdNumber,
  mergeStudentExtraFields
} = require('./student-import');
const {
  buildTrackReport, buildClassReport, buildScopedStudentReport, minimizeClassReport, splitTrackValues,
  studentHasTrack, resolveStudentTrackIds, buildClassName
} = require('./database-report');
const { getWeekStart, collectTeacherUpcomingLessons, collectTeacherTrackOccurrences } = require('./teacher-profile');
const { copyScheduleWeekIfEmpty, fillPastScheduleWeeks } = require('./schedule-week-copy');
const { copyScheduleAcrossYear } = require('./schedule-year-copy');
const { findClassTimeConflict, findTeacherTimeConflicts } = require('./schedule-conflicts');
let generatedHolidayRange = '';
const { collectFutureScheduleOccurrences, scheduleOccurrenceWeeks } = require('./schedule-series');
const { validateScheduleChange, occurrenceChangeMetadata } = require('./schedule-change');
const { validateCalendarEventSettings, validateOptionalTimeRange, calendarEventAffectsLesson } = require('./calendar-event-schedule');
const { initializeRoomMap, registerRoomMapRoutes, getRoomDefault } = require('./room-map');
const { initializeRoomBookings, registerRoomBookingRoutes, assignLesson, copyLessonRoom, tryCopyLessonRoom } = require('./room-bookings');
const { initializeTrackSchedule, registerTrackScheduleRoutes } = require('./track-schedule');
const { registerTrackScheduleImportRoutes } = require('./track-schedule-import');
const {
  loadContext: loadSpecializationContext, resolveSpecializationField, collectUnknown: collectUnknownSpecializations,
  validateMappings: validateSpecializationMappings, saveAliases: saveSpecializationAliases,
  registerTeacherSpecializationRoutes, validateSpecializationInput
} = require('./teacher-specializations');
const { initializeWeddings, updateDueWeddings, registerWedding, validDate } = require('./student-weddings');
const { getFamilyLeaveSettings, saveFamilyLeaveSettings, excusedAbsenceDates, getCustomEventDates, setCustomEventDate, ensureFamilyEventDatesTable } = require('./family-event-leave');
const attendanceReport = require('./attendance-report');
const { initializeApprovedLeave, listApprovedLeave, addApprovedLeave, addLeaveExcuses } = require('./attendance-approved-leave');
const {
  initializeStudentPromotionSchema,
  canUndoStudentYearPromotion,
  promoteStudentYears,
  undoStudentYearPromotion
} = require('./student-promotion');
const { saveStudentPhoto, clearStudentPhoto } = require('./student-photo');
const { initializeMessageAttachments, attachmentUpload, insertAttachment, findAttachment } = require('./message-attachments');
const { initializeMessageReplies, findReplyTarget, editOwnMessage } = require('./message-replies');
const { createBackup } = require('./backup');
const { registerBackupRoutes } = require('./backup-restore');
const { registerICalRoutes } = require('./integrations-ical');
const { registerKioskRoutes } = require('./kiosk-services');
const {
  initializePushNotifications,
  saveSubscription,
  removeSubscription,
  sendNotification,
  getPreferences,
  getNotificationLog,
  markNotificationAsRead,
  getUnreadCount
} = require('./notifications-push');
const { registerScheduledChecks } = require('./notifications-scheduler');
const { countStudentsToReorder, normalizeStudentNameOrder, nameSearchCondition } = require('./student-name-order');
const { initializeStudentFees, registerStudentFeeRoutes } = require('./student-fees');
const { createExamGrades } = require('./exam-grades');
const { initializePaymentSchema, paymentConfigFromEnv, computeLoanCharge, createPaymentProvider, createPaymentService, registerPublicPaymentPages } = require('./payments');
const {
  buildPrintData, buildDayBoard, smtpConfigFromEnv, emailTeacherSchedules,
  weekStartOf: schedulePrintWeekStart, isValidDate: isValidPrintDate
} = require('./schedule-print');
const { initializeUserActivity, createPresenceTracker, israelToday } = require('./user-presence');
const {
  initializeEquipmentMaintenance, getEquipmentMaintenanceSummary,
  registerEquipmentMaintenanceRoutes
} = require('./equipment-maintenance');
const { INSTRUCTION_WINDOWS, KODESH_CUTOFFS, validateKodeshSlot } = require('./schedule-availability');
const {
  PERMISSION_ACTIONS,
  PERMISSION_CATALOG,
  getApiPermission,
  permissionMapFromRows,
  initializePermissionSchema
} = require('./permissions');
const approvalAssets = require('./approval-assets');
const approvalRequests = require('./approval-requests');

const dataDir = process.env.STUDIO_DATA_DIR || __dirname;
const uploadsDir = process.env.STUDIO_DATA_DIR
  ? path.join(dataDir, 'uploads')
  : path.join(__dirname, 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => cb(null, `${Date.now()}-${file.originalname}`)
  }),
  fileFilter: (req, file, cb) => cb(null, file.mimetype.startsWith('image/'))
});

// Student documents are private: stored outside /uploads and served only through an authenticated route
const requirementFilesDir = process.env.STUDIO_DATA_DIR
  ? path.join(dataDir, 'requirement-files')
  : path.join(__dirname, 'requirement-files');
fs.mkdirSync(requirementFilesDir, { recursive: true });
const FILE_TYPES = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const requirementUpload = multer({
  storage: multer.diskStorage({
    destination: requirementFilesDir,
    filename: (req, file, cb) => cb(null, `${randomBytes(16).toString('hex')}${FILE_TYPES[file.mimetype] || ''}`)
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => cb(null, Boolean(FILE_TYPES[file.mimetype]))
});

const xlsxUpload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});

const app = express();
const baseDb = new Database(path.join(dataDir, 'studio.db'));
// A seminar may route requests to another database (the demo gives every browser its own copy)
const db = seminarHooks.wrapDatabase ? seminarHooks.wrapDatabase(baseDb, { app }) : baseDb;
initializeAuthSchema(db);
initializePermissionSchema(db);
db.exec(`
  CREATE TABLE IF NOT EXISTS uploaded_file_permissions (
    filename TEXT PRIMARY KEY,
    permission_key TEXT NOT NULL
  );
`);
db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
const sessionCols2 = db.prepare('PRAGMA table_info(sessions)').all().map(c => c.name);
if (!sessionCols2.includes('last_seen')) db.exec('ALTER TABLE sessions ADD COLUMN last_seen TEXT');

// Only the system's own address (and the local dev server) may call the API from a browser.
app.use(cors((req, callback) => callback(null, { origin: isAllowedOrigin(req), credentials: true })));
app.use(express.json());
app.use((req, res, next) => {
  if (useHttps) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});

// Logo, letterhead, landing screenshots and sample files come from the institution's branding folder
app.use(express.static(branding.publicDir));

const frontendDir = path.join(__dirname, '../frontend/dist/frontend/browser');
if (fs.existsSync(frontendDir)) {
  app.use(express.static(frontendDir));
  app.use((req, res, next) => {
    // The payment gateway pages (inside the iframe) are served by the server, not by the frontend
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/uploads/') || req.path.startsWith('/payment-gateway/')) return next();
    res.sendFile(path.join(frontendDir, 'index.html'));
  });
}

const sessionCookie = 'studio_session';
const sessionDurationSeconds = SESSION_SECONDS;
const googleOAuthClient = new OAuth2Client();
const googleClientId = process.env.GOOGLE_CLIENT_ID?.trim() || '';
const certDirForCheck = process.env.STUDIO_CERT_DIR || path.join(__dirname, 'certs');
const useHttps = fs.existsSync(path.join(certDirForCheck, 'key.pem')) && fs.existsSync(path.join(certDirForCheck, 'cert.pem'));

function appendSessionCookie(res, value, remember, clear = false) {
  res.append('Set-Cookie', makeSessionCookie(value, remember, useHttps || process.env.NODE_ENV === 'production', clear));
}

function getSessionToken(req) {
  const cookie = req.headers.cookie?.split(';').map(part => part.trim())
    .find(part => part.startsWith(`${sessionCookie}=`));
  return cookie ? cookie.slice(sessionCookie.length + 1) : null;
}

function isAllowedOrigin(req) {
  const origin = req.get('origin');
  if (!origin) return true;
  const host = req.get('host');
  const configuredOrigin = process.env.APP_ORIGIN?.replace(/\/$/, '');
  const allowedOrigins = new Set([
    configuredOrigin,
    `http://${host}`,
    `https://${host}`,
    'http://localhost:4200',
    'http://localhost:4201',
    'http://localhost:4202',
    'http://127.0.0.1:4200',
    'http://127.0.0.1:4201'
  ].filter(Boolean));
  return allowedOrigins.has(origin);
}

function authenticate(req, res, next) {
  const token = getSessionToken(req);
  if (!token) return res.status(401).json({ error: 'נדרשת התחברות' });

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const user = db.prepare(`
    SELECT u.id, u.name, u.email, u.role, u.coordinator_track
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1
  `).get(tokenHash, new Date().toISOString());
  if (!user) return res.status(401).json({ error: 'פג תוקף ההתחברות, יש להתחבר מחדש' });
  db.prepare('UPDATE sessions SET last_seen = ? WHERE token_hash = ?').run(new Date().toISOString(), tokenHash);
  req.user = user;
  next();
}

function getUserPermissions(role) {
  const rows = db.prepare(
    'SELECT permission_key, action, enabled FROM role_permissions WHERE role_key = ?'
  ).all(role);
  return permissionMapFromRows(rows, role);
}

function getItemFeature(itemType) {
  return ({ student: 'students', equipment: 'equipment' })[itemType] || null;
}

function registerUploadedFile(file, feature) {
  db.prepare('INSERT OR REPLACE INTO uploaded_file_permissions (filename, permission_key) VALUES (?, ?)')
    .run(file.filename, feature);
}

function getRoleName(role) {
  return db.prepare('SELECT name FROM system_roles WHERE role_key = ?').get(role)?.name || role;
}

function createUserSession(user, res, remember) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + sessionDurationSeconds * 1000).toISOString();
  const tokenHash = createHash('sha256').update(token).digest('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenHash, user.id, expiresAt);
  seminarHooks.onLogin?.(res.req, res, user, tokenHash);
  appendSessionCookie(res, token, remember);
  presence.recordLogin(user.id);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    coordinator_track: user.coordinator_track || null,
    role_name: getRoleName(user.role),
    permissions: getUserPermissions(user.role),
    ...(seminarHooks.userInfo ? seminarHooks.userInfo(user) : {})
  };
}

function authorizeApi(req, res, next) {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !isAllowedOrigin(req)) {
    return res.status(403).json({ error: 'מקור הבקשה אינו מורשה' });
  }
  if (/^\/(?:users|roles|permissions)(?:\/|$)/.test(req.path) && req.user.role !== 'admin') {
    return res.status(403).json({ error: 'פעולה זו מיועדת למנהלת מערכת בלבד' });
  }
  next();
}

function authorizePermission(req, res, next) {
  if (req.user.role === 'admin' || ['HEAD', 'OPTIONS'].includes(req.method) || req.path === '/auth/me' || req.path === '/stats') return next();
  const required = getApiPermission(req.path, req.method);
  if (!required) return res.status(403).json({ error: 'לא הוגדרה הרשאה לפעולה זו' });
  const permissions = getUserPermissions(req.user.role);
  const requiredActions = required.actions || [required.action];
  if (requiredActions.some(action => !permissions[required.feature]?.[action])) {
    return res.status(403).json({ error: 'אין לך הרשאה לבצע פעולה זו' });
  }
  next();
}

app.get('/api/branding', (_req, res) => {
  res.json(publicBranding(branding, seminarHooks));
});

app.get('/api/auth/google-config', (_req, res) => {
  res.json({ enabled: Boolean(googleClientId), clientId: googleClientId || null });
});

const loginRateLimiter = createLoginRateLimiter({ maxPerIp: 50 });
setInterval(() => loginRateLimiter.prune(), 10 * 60 * 1000).unref();

seminarHooks.registerPublicRoutes?.(app, { db, baseDb, dataDir });

app.post('/api/auth/login', (req, res) => {
  if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'מקור הבקשה אינו מורשה' });
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = req.body?.password;
  if (!email || typeof password !== 'string') {
    return res.status(400).json({ error: 'נא להזין אימייל וסיסמה' });
  }

  const clientIp = req.ip || req.socket?.remoteAddress;
  const waitSeconds = loginRateLimiter.retryAfterSeconds(clientIp, email);
  if (waitSeconds > 0) {
    res.setHeader('Retry-After', String(waitSeconds));
    return res.status(429).json({ error: `יותר מדי ניסיונות כניסה שגויים. נסי שוב בעוד ${Math.ceil(waitSeconds / 60)} דקות.` });
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE AND active = 1').get(email);
  if (!user || !verifyPassword(password, user.password_salt, user.password_hash)) {
    loginRateLimiter.recordFailure(clientIp, email);
    return res.status(401).json({ error: 'האימייל או הסיסמה שגויים' });
  }

  loginRateLimiter.recordSuccess(clientIp, email);
  res.json(createUserSession(user, res, req.body?.remember === true));
});

app.post('/api/auth/google', async (req, res) => {
  if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'מקור הבקשה אינו מורשה' });
  if (!googleClientId) return res.status(503).json({ error: 'התחברות Google לא הוגדרה במערכת' });

  const credential = req.body?.credential;
  if (typeof credential !== 'string' || credential.length > 10000) {
    return res.status(400).json({ error: 'נתוני ההתחברות של Google אינם תקינים' });
  }

  let payload;
  try {
    const ticket = await googleOAuthClient.verifyIdToken({
      idToken: credential,
      audience: googleClientId
    });
    payload = ticket.getPayload();
  } catch (error) {
    console.error('Google sign-in token verification failed:', error.message);
    return res.status(401).json({ error: 'לא ניתן לאמת את חשבון Google. נסי להתחבר שוב.' });
  }

  const email = payload?.email?.trim().toLowerCase();
  if (payload?.email_verified !== true || !email) {
    return res.status(401).json({ error: 'כתובת האימייל בחשבון Google אינה מאומתת' });
  }

  const user = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE AND active = 1').get(email);
  if (!user) return res.status(403).json({ error: 'אין חשבון פעיל במערכת עבור כתובת האימייל הזו' });

  res.json(createUserSession(user, res, req.body?.remember === true));
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedOrigin(req)) return res.status(403).json({ error: 'מקור הבקשה אינו מורשה' });
  const token = getSessionToken(req);
  if (token) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const session = db.prepare('SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?')
      .get(tokenHash, new Date().toISOString());
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    if (session) {
      presence.recordLogout(session.user_id);
      const stillLoggedIn = db.prepare('SELECT 1 FROM sessions WHERE user_id = ? AND expires_at > ?')
        .get(session.user_id, new Date().toISOString());
      if (!stillLoggedIn) presence.forgetUser(session.user_id);
    }
  }
  appendSessionCookie(res, '', false, true);
  res.json({ success: true });
});

app.use('/api', authenticate, authorizeApi, authorizePermission);
seminarHooks.registerAuthenticatedRoutes?.(app, { db, baseDb, dataDir });

// קבצים שהועלו (תמונות תלמידות, תמונות ציוד, סריקות פיקדון, מסמכים) מוגשים רק למשתמשת מחוברת,
// ורק אם יש לה הרשאת צפייה בתחום של רשומה שמפנה לקובץ. קובץ שאף רשומה לא מפנה אליו — לא מוגש.
// הרישום ב-uploaded_file_permissions מכסה קובץ שזה עתה הועלה ועוד לא נשמר ברשומה (תצוגה מקדימה).
const UPLOAD_OWNERS = [
  { feature: 'students', sql: 'SELECT 1 FROM students WHERE photo_url = ? LIMIT 1' },
  { feature: 'students', sql: 'SELECT 1 FROM student_documents WHERE file_url = ? LIMIT 1' },
  { feature: 'equipment', sql: 'SELECT 1 FROM equipment WHERE image_url = ? LIMIT 1' },
  { feature: 'loans', sql: 'SELECT 1 FROM loans WHERE deposit_scan_url = ? LIMIT 1' },
];
function uploadFeatures(filename) {
  const url = `/uploads/${filename}`;
  const features = new Set();
  for (const { feature, sql } of UPLOAD_OWNERS) {
    try {
      if (db.prepare(sql).get(url)) features.add(feature);
    } catch {
      // טבלה או עמודה שעוד לא נוצרו (מסד נתונים חדש) — פשוט אין הפניה משם
    }
  }
  const registered = db.prepare('SELECT permission_key FROM uploaded_file_permissions WHERE filename = ?').get(filename);
  if (registered) features.add(registered.permission_key);
  return [...features];
}

app.get('/uploads/:name', authenticate, (req, res) => {
  const filename = req.params.name;
  if (!filename || filename !== path.basename(filename) || filename.startsWith('.')) {
    return res.status(404).end();
  }
  const features = uploadFeatures(filename);
  if (!features.length) return res.status(404).end();
  if (req.user.role !== 'admin') {
    const permissions = getUserPermissions(req.user.role);
    if (!features.some(feature => permissions[feature]?.view)) {
      return res.status(403).json({ error: 'אין לך הרשאה לצפות בקובץ זה' });
    }
  }
  res.set({
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
    // גם אם הועלה קובץ עם קוד (למשל SVG), הדפדפן לא יריץ אותו
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox"
  });
  res.sendFile(filename, { root: uploadsDir, dotfiles: 'deny' }, error => {
    if (error && !res.headersSent) res.status(error.status === 404 ? 404 : 500).end();
  });
});

// חתימות (מנהלת, מזכירה, מורה וכל חותמת אחרת) ובלאנק רקע לאישורים — קבצים רגישים,
// לכן הם נשמרים בתיקיית הנתונים (לא בקוד ולא ב-git) ומוגשים רק למשתמשת מחוברת עם הרשאת אישורים.
// מיקום: <STUDIO_DATA_DIR>/signatures/ (נכלל בגיבוי היומי)
const signaturesDir = path.join(dataDir, 'signatures');
fs.mkdirSync(signaturesDir, { recursive: true });
const approvalImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => cb(null, Boolean(approvalAssets.IMAGE_TYPES[file.mimetype]))
});
// קורא קובץ תמונה אחד מהבקשה (אם נשלח), ומחזיר שגיאה ידידותית אם הוא גדול מדי או לא תמונה
function readApprovalImage(req, res, next) {
  approvalImageUpload.single('image')(req, res, error => {
    if (error) {
      const message = error.code === 'LIMIT_FILE_SIZE' ? 'הקובץ גדול מדי (עד 5MB)' : 'העלאת הקובץ נכשלה';
      return res.status(400).json({ error: message });
    }
    next();
  });
}
// שומר את התמונה שהועלתה בתיקיית החתימות בשם אקראי. מחזיר את שם הקובץ, או null אם התוכן אינו תמונה
function storeApprovalImage(file, prefix) {
  const extension = approvalAssets.detectImageExtension(file?.buffer);
  if (!extension) return null;
  const name = approvalAssets.randomImageName(prefix, extension);
  fs.writeFileSync(path.join(signaturesDir, name), file.buffer, { flag: 'wx' });
  return name;
}
function removeApprovalImage(name) {
  if (!approvalAssets.isSafeStoredName(name)) return;
  fs.rm(path.join(signaturesDir, name), { force: true }, error => {
    if (error) console.error('Could not remove approval image:', error.message);
  });
}
function sendApprovalImage(res, name) {
  if (!approvalAssets.isSafeStoredName(name) || !fs.existsSync(path.join(signaturesDir, name))) {
    return res.status(404).json({ error: 'הקובץ לא נמצא' });
  }
  res.set({
    'Cache-Control': 'private, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox"
  });
  res.sendFile(name, { root: signaturesDir, dotfiles: 'deny' });
}
function canManageApprovals(req) {
  return req.user.role === 'admin' || req.user.role === 'secretary';
}

// יומן פעילויות: כל פעולת שינוי נרשמת למשתמשת בביצוע אחרי הסגירה
app.use('/api', (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !req.path.startsWith('/presence/')) {
    const { method, path: apiPath } = req;
    const userId = req.user.id;
    res.on('finish', () => {
      if (res.statusCode >= 400) return;
      try {
        const feature = getApiPermission(apiPath, method)?.feature;
        presence.recordAction(userId, method, apiPath, feature);
      } catch (error) {
        console.error('Could not record user activity:', error.message);
      }
    });
  }
  next();
});

app.post('/api/presence/heartbeat', (req, res) => {
  if (!presence.heartbeat(req.user.id, req.body)) return res.status(400).json({ error: 'פרטי פעילות לא תקינים' });
  res.status(204).end();
});

app.post('/api/presence/leave', (req, res) => {
  presence.leave(req.user.id, String(req.body?.tabId || ''));
  res.status(204).end();
});

// מי במערכת עכשיו — מנהלת בלבד (authorizeApi חוסם /users למי שאינה מנהלת)
app.get('/api/users/presence', (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.name, u.email, u.role, r.name AS role_name, u.active
    FROM users u LEFT JOIN system_roles r ON r.role_key = u.role
    WHERE u.active = 1
  `).all();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ now: new Date().toISOString(), users: presence.snapshot(users) });
});

// מה המשתמשת עשתה ביום מסוים (ברירת מחדל: היום) — מנהלת בלבד
app.get('/api/users/:id/activity', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'מזהה משתמשת לא תקין' });
  const user = db.prepare('SELECT id, name FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'המשתמשת לא נמצאה' });
  const date = req.query.date === undefined ? israelToday(Date.now()) : String(req.query.date);
  const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date) {
    return res.status(400).json({ error: 'תאריך לא תקין' });
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ user, ...presence.statusOf(id), ...presence.dayActivity(id, date) });
});

app.get('/api/permissions', (req, res) => {
  const roles = db.prepare('SELECT role_key, name, is_system FROM system_roles ORDER BY is_system DESC, name COLLATE NOCASE').all();
  const permissions = db.prepare('SELECT role_key, permission_key, action, enabled FROM role_permissions').all();
  res.json({
    actions: PERMISSION_ACTIONS,
    catalog: PERMISSION_CATALOG,
    roles: roles.map(role => ({
      ...role,
      permissions: permissionMapFromRows(permissions.filter(item => item.role_key === role.role_key), role.role_key)
    }))
  });
});

app.post('/api/roles', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 60) return res.status(400).json({ error: 'שם התפקיד חייב להכיל 1 עד 60 תווים' });
  try {
    const roleKey = `custom_${randomBytes(8).toString('hex')}`;
    const insertRole = db.prepare('INSERT INTO system_roles (role_key, name, is_system) VALUES (?, ?, 0)');
    const insert = db.prepare(
      'INSERT INTO role_permissions (role_key, permission_key, action, enabled) VALUES (?, ?, ?, 0)'
    );
    const createRole = db.transaction(() => {
      insertRole.run(roleKey, name);
      for (const { key } of PERMISSION_CATALOG) {
        for (const action of PERMISSION_ACTIONS) insert.run(roleKey, key, action);
      }
    });
    createRole();
    res.status(201).json({ role_key: roleKey, name, is_system: 0, permissions: getUserPermissions(roleKey) });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'כבר קיים תפקיד בשם זה' });
    throw error;
  }
});

app.put('/api/roles/:roleKey/permissions', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  const role = db.prepare('SELECT role_key, is_system FROM system_roles WHERE role_key = ?').get(req.params.roleKey);
  if (!role) return res.status(404).json({ error: 'התפקיד לא נמצא' });
  if (role.role_key === 'admin') return res.status(400).json({ error: 'הרשאות מנהלת המערכת קבועות ומלאות' });
  const permissions = req.body?.permissions;
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) {
    return res.status(400).json({ error: 'מבנה ההרשאות אינו תקין' });
  }
  for (const { key } of PERMISSION_CATALOG) {
    for (const action of PERMISSION_ACTIONS) {
      if (typeof permissions[key]?.[action] !== 'boolean') {
        return res.status(400).json({ error: `חסרה הרשאה תקינה עבור ${key}.${action}` });
      }
    }
  }
  const update = db.prepare(
    'UPDATE role_permissions SET enabled = ? WHERE role_key = ? AND permission_key = ? AND action = ?'
  );
  const save = db.transaction(() => {
    for (const { key } of PERMISSION_CATALOG) {
      for (const action of PERMISSION_ACTIONS) {
        update.run(permissions[key][action] ? 1 : 0, role.role_key, key, action);
      }
    }
  });
  save();
  res.json({ success: true, permissions: getUserPermissions(role.role_key) });
});

db.exec(`
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    read_at TEXT
  );
  CREATE INDEX IF NOT EXISTS messages_sender_id_idx ON messages(sender_id, created_at);
  CREATE INDEX IF NOT EXISTS messages_recipient_id_idx ON messages(recipient_id, created_at);
  CREATE TABLE IF NOT EXISTS message_reactions (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id, emoji)
  );
  CREATE TABLE IF NOT EXISTS personal_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    source_message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    due_date TEXT NOT NULL,
    completed_at TEXT,
    created_at TEXT NOT NULL,
    UNIQUE (user_id, source_message_id)
  );
  CREATE INDEX IF NOT EXISTS personal_tasks_user_due_idx ON personal_tasks(user_id, due_date);
  CREATE TABLE IF NOT EXISTS user_favorites (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL CHECK (item_type IN ('student', 'equipment')),
    item_id TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, item_type, item_id)
  );
  CREATE TABLE IF NOT EXISTS staff_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_type TEXT NOT NULL CHECK (item_type IN ('student', 'equipment')),
    item_id TEXT NOT NULL,
    body TEXT NOT NULL CHECK (length(body) <= 2000),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS staff_notes_item_idx ON staff_notes(item_type, item_id, created_at DESC);
  CREATE TABLE IF NOT EXISTS activity_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    item_type TEXT NOT NULL,
    item_id TEXT NOT NULL,
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS activity_log_created_idx ON activity_log(created_at DESC);
  CREATE TABLE IF NOT EXISTS calendar_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    event_date TEXT NOT NULL,
    hebrew_year INTEGER NOT NULL,
    category TEXT NOT NULL,
    source_sheet TEXT NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE (event_date, title, category, source_sheet)
  );
  CREATE INDEX IF NOT EXISTS calendar_events_date_idx ON calendar_events(event_date);
  CREATE TABLE IF NOT EXISTS page_topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS personal_pages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topic_id INTEGER NOT NULL REFERENCES page_topics(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public')),
    created_by INTEGER NOT NULL REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS personal_pages_topic_idx ON personal_pages(topic_id);
  CREATE TABLE IF NOT EXISTS page_access_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page_id INTEGER NOT NULL REFERENCES personal_pages(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    decided_at TEXT,
    seen_at TEXT,
    granted_seen_at TEXT,
    UNIQUE (page_id, user_id)
  );
`);

// הוספת seen_at לטבלאות קיימות (CREATE IF NOT EXISTS לא מוסיף עמודות)
const requestCols = db.prepare('PRAGMA table_info(page_access_requests)').all().map((c) => c.name);
if (!requestCols.includes('seen_at')) db.exec('ALTER TABLE page_access_requests ADD COLUMN seen_at TEXT');
if (!requestCols.includes('granted_seen_at')) db.exec('ALTER TABLE page_access_requests ADD COLUMN granted_seen_at TEXT');

// Migration: calendar_events — הוספת עמודת notes
const calEventCols = db.prepare('PRAGMA table_info(calendar_events)').all().map(c => c.name);
if (!calEventCols.includes('notes')) db.exec("ALTER TABLE calendar_events ADD COLUMN notes TEXT NOT NULL DEFAULT ''");
if (!calEventCols.includes('all_day')) db.exec('ALTER TABLE calendar_events ADD COLUMN all_day INTEGER NOT NULL DEFAULT 0');
if (!calEventCols.includes('start_time')) db.exec('ALTER TABLE calendar_events ADD COLUMN start_time TEXT');
if (!calEventCols.includes('end_time')) db.exec('ALTER TABLE calendar_events ADD COLUMN end_time TEXT');
if (!calEventCols.includes('class_scope')) db.exec("ALTER TABLE calendar_events ADD COLUMN class_scope TEXT NOT NULL DEFAULT 'none'");
if (!calEventCols.includes('class_year')) db.exec('ALTER TABLE calendar_events ADD COLUMN class_year TEXT');
if (!calEventCols.includes('class_parallel')) db.exec('ALTER TABLE calendar_events ADD COLUMN class_parallel TEXT');
if (!calEventCols.includes('is_school_holiday')) db.exec('ALTER TABLE calendar_events ADD COLUMN is_school_holiday INTEGER NOT NULL DEFAULT 0');

// תיק סרוק — מסמכים של תלמידה
db.exec(`
  CREATE TABLE IF NOT EXISTS student_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_number TEXT NOT NULL REFERENCES students(id_number) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    file_url  TEXT NOT NULL,
    uploaded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS student_documents_student_idx ON student_documents(id_number);
`);

// לוח מודעות לתלמידה
db.exec(`
  CREATE TABLE IF NOT EXISTS student_notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_number TEXT NOT NULL REFERENCES students(id_number) ON DELETE CASCADE,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    notice_date TEXT NOT NULL,
    visibility TEXT NOT NULL DEFAULT 'staff' CHECK (visibility IN ('staff','student','all')),
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS student_notices_student_idx ON student_notices(id_number);
`);

// Migration: personal_tasks — הוספת עמודת visibility וביטול חובת source_message_id
const taskCols = db.prepare('PRAGMA table_info(personal_tasks)').all().map((c) => c.name);
if (!taskCols.includes('visibility')) db.exec("ALTER TABLE personal_tasks ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private'");

// Migration: student photo
// Migration: source_message_id — הפיכה ל-nullable (לאפשר משימות ישירות ללא הודעה)
// SQLite לא תומך ב-ALTER COLUMN, לכן נבצע recreate אם source_message_id עדיין NOT NULL
const srcCol = db.prepare('PRAGMA table_info(personal_tasks)').all().find(c => c.name === 'source_message_id');
if (srcCol && srcCol.notnull === 1) {
  db.exec(`
    PRAGMA foreign_keys=OFF;
    CREATE TABLE IF NOT EXISTS personal_tasks_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source_message_id INTEGER REFERENCES messages(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      completed_at TEXT,
      created_at TEXT NOT NULL,
      visibility TEXT NOT NULL DEFAULT 'private'
    );
    INSERT INTO personal_tasks_new (id, user_id, source_message_id, title, due_date, completed_at, created_at, visibility)
      SELECT id, user_id, source_message_id, title, due_date, completed_at, created_at,
        COALESCE(visibility, 'private')
      FROM personal_tasks;
    DROP TABLE personal_tasks;
    ALTER TABLE personal_tasks_new RENAME TO personal_tasks;
    CREATE INDEX IF NOT EXISTS personal_tasks_user_due_idx ON personal_tasks(user_id, due_date);
    PRAGMA foreign_keys=ON;
  `);
}
const migratedTaskCols = db.prepare('PRAGMA table_info(personal_tasks)').all().map((c) => c.name);
if (!migratedTaskCols.includes('start_time')) db.exec('ALTER TABLE personal_tasks ADD COLUMN start_time TEXT');
if (!migratedTaskCols.includes('end_time')) db.exec('ALTER TABLE personal_tasks ADD COLUMN end_time TEXT');

// ?? דפים אישיים (נושאים / דפים / הרשאות) ??????????????????
db.exec(`
  CREATE UNIQUE INDEX IF NOT EXISTS personal_tasks_user_source_message_unique_idx
  ON personal_tasks(user_id, source_message_id)
`);

// Task shares — allows sharing a personal task with specific users
db.exec(`
  CREATE TABLE IF NOT EXISTS task_shares (
    task_id INTEGER NOT NULL REFERENCES personal_tasks(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, user_id)
  );
`);

function pageRow(row, userId) {
  if (!row) return row;
  return { ...row, is_owner: row.created_by === userId };
}

// מגדיר את הבקשות שהיוצר/ת כבר ראה/תה (לא חדשות יותר)
function markRequestsSeen(userId, topicId) {
  if (topicId) {
    db.prepare(`
      UPDATE page_access_requests SET seen_at = datetime('now')
      WHERE status = 'pending' AND seen_at IS NULL
        AND page_id IN (SELECT id FROM personal_pages WHERE created_by = ? AND topic_id = ?)
    `).run(userId, topicId);
  } else {
    db.prepare(`
      UPDATE page_access_requests SET seen_at = datetime('now')
      WHERE status = 'pending' AND seen_at IS NULL
        AND page_id IN (SELECT id FROM personal_pages WHERE created_by = ?)
    `).run(userId);
  }
}

app.get('/api/pages/topics', (req, res) => {
  const topics = db.prepare(`
    SELECT t.id, t.name, t.created_by,
      (SELECT COUNT(*) FROM personal_pages p WHERE p.topic_id = t.id AND (p.visibility = 'public' OR p.created_by = ? OR EXISTS (
        SELECT 1 FROM page_access_requests r WHERE r.page_id = p.id AND r.user_id = ? AND r.status = 'approved'))) AS page_count,
      (SELECT COUNT(*) FROM page_access_requests r JOIN personal_pages p ON p.id = r.page_id
        WHERE p.topic_id = t.id AND p.created_by = ? AND r.status = 'pending' AND r.seen_at IS NULL) AS pending_requests,
      (SELECT COUNT(*) FROM page_access_requests r JOIN personal_pages p ON p.id = r.page_id
        WHERE p.topic_id = t.id AND r.user_id = ? AND r.status = 'approved' AND r.granted_seen_at IS NULL) AS granted_requests
    FROM page_topics t ORDER BY t.name
  `).all(req.user.id, req.user.id, req.user.id, req.user.id);
  res.json(topics);
});

app.post('/api/pages/topics', (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'נא להזין שם נושא' });
  const existing = db.prepare('SELECT id FROM page_topics WHERE name = ?').get(name);
  if (existing) return res.json(existing);
  const result = db.prepare('INSERT INTO page_topics (name, created_by) VALUES (?, ?)').run(name, req.user.id);
  res.status(201).json({ id: result.lastInsertRowid, name });
});

app.delete('/api/pages/topics/:id', (req, res) => {
  const topic = db.prepare('SELECT id, created_by FROM page_topics WHERE id = ?').get(Number(req.params.id));
  if (!topic) return res.status(404).json({ error: 'נושא לא נמצא' });
  if (topic.created_by !== req.user.id) return res.status(403).json({ error: 'רק היוצר/ת יכול/ה למחוק את הנושא' });
  const count = db.prepare('SELECT COUNT(*) AS c FROM personal_pages WHERE topic_id = ?').get(topic.id).c;
  if (count > 0 && !req.query.force) {
    return res.status(409).json({ error: `קיימים ${count} דפים בנושא. הוסיפי ?force=1 למחיקה מלאה.` });
  }
  db.prepare('DELETE FROM page_topics WHERE id = ?').run(topic.id);
  res.json({ success: true, deleted_pages: count });
});

app.get('/api/pages/topics/:id/pages', (req, res) => {
  const topicId = Number(req.params.id);
  markRequestsSeen(req.user.id, topicId);
  // מסמן שהמבקש/ת ראה/תה את האישורים בנושא הזה
  db.prepare(`
    UPDATE page_access_requests SET granted_seen_at = datetime('now')
    WHERE user_id = ? AND status = 'approved' AND granted_seen_at IS NULL
      AND page_id IN (SELECT id FROM personal_pages WHERE topic_id = ?)
  `).run(req.user.id, topicId);
  const rows = db.prepare(`
    SELECT p.*, u.name AS creator_name,
      (CASE WHEN p.created_by = ? THEN 1 ELSE 0 END) AS can_edit,
      (CASE WHEN p.visibility = 'public' OR p.created_by = ? OR EXISTS (
        SELECT 1 FROM page_access_requests r WHERE r.page_id = p.id AND r.user_id = ? AND r.status = 'approved')
        THEN 1 ELSE 0 END) AS can_view,
      (SELECT COUNT(*) FROM page_access_requests r WHERE r.page_id = p.id AND r.status = 'pending') AS pending_requests,
      (SELECT r.status FROM page_access_requests r WHERE r.page_id = p.id AND r.user_id = ?) AS my_request_status
    FROM personal_pages p JOIN users u ON u.id = p.created_by
    WHERE p.topic_id = ?
    ORDER BY p.created_at DESC
  `).all(req.user.id, req.user.id, req.user.id, req.user.id, topicId);
  res.json(rows);
});

app.post('/api/pages/topics/:id/pages', (req, res) => {
  const topicId = Number(req.params.id);
  const topic = db.prepare('SELECT id FROM page_topics WHERE id = ?').get(topicId);
  if (!topic) return res.status(404).json({ error: 'נושא לא נמצא' });
  const title = String(req.body?.title || '').trim();
  const body = String(req.body?.body || '');
  const visibility = req.body?.visibility === 'public' ? 'public' : 'private';
  if (!title || !body.trim()) return res.status(400).json({ error: 'נא למלא כותרת ותוכן' });
  const result = db.prepare(`
    INSERT INTO personal_pages (topic_id, title, body, visibility, created_by)
    VALUES (?, ?, ?, ?, ?)
  `).run(topicId, title, body, visibility, req.user.id);
  res.status(201).json({ id: result.lastInsertRowid });
});

app.get('/api/pages/:id', (req, res) => {
  const page = db.prepare(`
    SELECT p.*, u.name AS creator_name,
      (CASE WHEN p.created_by = ? THEN 1 ELSE 0 END) AS can_edit,
      (CASE WHEN p.visibility = 'public' OR p.created_by = ? OR EXISTS (
        SELECT 1 FROM page_access_requests r WHERE r.page_id = p.id AND r.user_id = ? AND r.status = 'approved')
        THEN 1 ELSE 0 END) AS can_view
    FROM personal_pages p JOIN users u ON u.id = p.created_by
    WHERE p.id = ?
  `).get(req.user.id, req.user.id, req.user.id, Number(req.params.id));
  if (!page) return res.status(404).json({ error: 'דף לא נמצא' });
  if (!page.can_view) return res.status(403).json({ error: 'אין לך הרשאת גישה לדף זה' });
  res.json(pageRow(page, req.user.id));
});

app.put('/api/pages/:id', (req, res) => {
  const page = db.prepare('SELECT * FROM personal_pages WHERE id = ?').get(Number(req.params.id));
  if (!page) return res.status(404).json({ error: 'דף לא נמצא' });
  if (page.created_by !== req.user.id) return res.status(403).json({ error: 'רק היוצר/ת יכול/ה לערוך את הדף' });
  const title = String(req.body?.title || '').trim();
  const body = String(req.body?.body || '');
  const visibility = req.body?.visibility === 'public' ? 'public' : 'private';
  if (!title || !body.trim()) return res.status(400).json({ error: 'נא למלא כותרת ותוכן' });
  db.prepare(`
    UPDATE personal_pages SET title = ?, body = ?, visibility = ?, updated_at = datetime('now') WHERE id = ?
  `).run(title, body, visibility, page.id);
  res.json({ success: true });
});

app.delete('/api/pages/:id', (req, res) => {
  const page = db.prepare('SELECT * FROM personal_pages WHERE id = ?').get(Number(req.params.id));
  if (!page) return res.status(404).json({ error: 'דף לא נמצא' });
  if (page.created_by !== req.user.id) return res.status(403).json({ error: 'רק היוצר/ת יכול/ה למחוק את הדף' });
  db.prepare('DELETE FROM personal_pages WHERE id = ?').run(page.id);
  res.json({ success: true });
});

// הרשאות גישה לדפים פרטיים
app.post('/api/pages/:id/request-access', (req, res) => {
  const page = db.prepare('SELECT id, created_by FROM personal_pages WHERE id = ?').get(Number(req.params.id));
  if (!page) return res.status(404).json({ error: 'דף לא נמצא' });
  if (page.created_by === req.user.id) return res.status(400).json({ error: 'זה הדף שלך' });
  const existing = db.prepare('SELECT id, status FROM page_access_requests WHERE page_id = ? AND user_id = ?').get(page.id, req.user.id);
  if (existing) return res.json({ status: existing.status });
  db.prepare('INSERT INTO page_access_requests (page_id, user_id) VALUES (?, ?)').run(page.id, req.user.id);
  res.status(201).json({ status: 'pending' });
});

app.get('/api/pages/:id/requests', (req, res) => {
  const page = db.prepare('SELECT id, created_by FROM personal_pages WHERE id = ?').get(Number(req.params.id));
  if (!page) return res.status(404).json({ error: 'דף לא נמצא' });
  if (page.created_by !== req.user.id) return res.status(403).json({ error: 'רק היוצר/ת יכול/ה לצפות בבקשות' });
  const rows = db.prepare(`
    SELECT r.id, r.status, r.created_at, u.id AS user_id, u.name AS user_name
    FROM page_access_requests r JOIN users u ON u.id = r.user_id
    WHERE r.page_id = ? ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC
  `).all(page.id);
  res.json(rows);
});

app.put('/api/pages/requests/:id', (req, res) => {
  const request = db.prepare(`
    SELECT r.*, p.created_by AS page_owner FROM page_access_requests r
    JOIN personal_pages p ON p.id = r.page_id WHERE r.id = ?
  `).get(Number(req.params.id));
  if (!request) return res.status(404).json({ error: 'בקשה לא נמצאה' });
  if (request.page_owner !== req.user.id) return res.status(403).json({ error: 'רק היוצר/ת יכול/ה לאשר בקשות' });
  const status = req.body?.status === 'approved' ? 'approved' : req.body?.status === 'denied' ? 'denied' : null;
  if (!status) return res.status(400).json({ error: 'ערך לא תקין' });
  db.prepare('UPDATE page_access_requests SET status = ?, decided_at = datetime(\'now\') WHERE id = ?').run(status, request.id);
  res.json({ success: true, status });
});

app.get('/api/pages/requests/incoming', (req, res) => {
  const rows = db.prepare(`
    SELECT r.id, r.status, r.created_at, p.id AS page_id, p.title AS page_title, u.name AS user_name
    FROM page_access_requests r
    JOIN personal_pages p ON p.id = r.page_id
    JOIN users u ON u.id = r.user_id
    WHERE p.created_by = ? AND r.status = 'pending'
    ORDER BY r.created_at DESC
  `).all(req.user.id);
  res.json(rows);
});

const allowedMessageReactions = new Set(['??', '??', '??', '??', '??', '??', '?', '?']);

app.get('/api/calendar-events', async (req, res) => {
  try {
    await ensureSchoolYearHolidays();
  } catch (error) {
    console.error('Automatic Israeli holiday generation failed:', error);
  }
  res.json(db.prepare(`
    SELECT id, title, event_date, hebrew_year, category, source_sheet, notes,
      all_day, start_time, end_time, class_scope, class_year, class_parallel, is_school_holiday
    FROM calendar_events
    ORDER BY event_date, category, title
  `).all());
});

// קבלת ארוע בודד לפי ID
app.get('/api/calendar-events/:id', (req, res) => {
  const event = db.prepare(
    `SELECT id, title, event_date, hebrew_year, category, source_sheet, notes,
      all_day, start_time, end_time, class_scope, class_year, class_parallel, is_school_holiday
     FROM calendar_events WHERE id = ?`
  ).get(Number(req.params.id));
  if (!event) return res.status(404).json({ error: 'הארוע לא נמצא' });
  res.json(event);
});

// עדכון ארוע
app.put('/api/calendar-events/:id', async (req, res) => {
  try {
    if (!getUserPermissions(req.user.role).calendar?.edit) {
      return res.status(403).json({ error: 'אין לך הרשאת שינוי בלוח השנה' });
    }
    const id = Number(req.params.id);
    const event = db.prepare('SELECT * FROM calendar_events WHERE id = ?').get(id);
    if (!event) return res.status(404).json({ error: 'הארוע לא נמצא' });

    const notes = String(req.body?.notes ?? '');
    // כותרת, תאריך וקטגוריה ניתנים לעדכון רק לארועים ידניים
    if (event.source_sheet === 'ידני') {
      const title = String(req.body?.title || '').trim();
      const event_date = req.body?.event_date;
      const category = String(req.body?.category || 'כללי').trim();
      const is_school_holiday = req.body?.is_school_holiday == null
        ? event.is_school_holiday : (req.body.is_school_holiday ? 1 : 0);
      const isLegacyEvent = event.class_scope === 'none';
      const all_day = is_school_holiday ? 1
        : req.body?.all_day == null ? (isLegacyEvent ? 1 : event.all_day) : (req.body.all_day ? 1 : 0);
      const start_time = req.body?.start_time ?? event.start_time;
      const end_time = req.body?.end_time ?? event.end_time;
      const class_scope = is_school_holiday ? 'all' : req.body?.class_scope ?? (isLegacyEvent ? 'all' : event.class_scope);
      const class_year = req.body?.class_year ?? event.class_year;
      const class_parallel = req.body?.class_parallel ?? event.class_parallel;
      if (!title) return res.status(400).json({ error: 'כותרת האירוע חסרה' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(event_date || ''))
        return res.status(400).json({ error: 'תאריך לא תקין' });
      const settingsError = validateCalendarEventSettings({ all_day, start_time, end_time, class_scope, class_year, class_parallel });
      if (settingsError) return res.status(400).json({ error: settingsError });
      let hebrewYear = 0;
      try {
        const { HDate } = await import('@hebcal/core');
        hebrewYear = new HDate(new Date(`${event_date}T12:00:00`)).getFullYear();
      } catch (_) {}
      db.prepare(`UPDATE calendar_events
        SET title=?, event_date=?, category=?, hebrew_year=?, notes=?, all_day=?, start_time=?, end_time=?,
          class_scope=?, class_year=?, class_parallel=?, is_school_holiday=? WHERE id=?`)
        .run(title, event_date, category, hebrewYear, notes, all_day, all_day ? null : start_time,
          all_day ? null : end_time, class_scope, class_year || null, class_scope === 'class' ? class_parallel : null,
          is_school_holiday, id);
    } else {
      // ארועים שיובאו — רק הערות ניתנות לעדכון
      db.prepare('UPDATE calendar_events SET notes=? WHERE id=?').run(notes, id);
    }
    res.json({ success: true });
  } catch (err) {
    console.error('calendar-events PUT error:', err);
    res.status(500).json({ error: 'שגיאה בעדכון האירוע: ' + (err.message || err) });
  }
});

// יצירת אירוע ידני מלוח השנה
app.post('/api/calendar-events', async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
      return res.status(403).json({ error: 'הרשאה נדרשת' });
    }
    const title = String(req.body?.title || '').trim();
    const startDate = String(req.body?.event_date || '');
    const endDate = String(req.body?.end_date || startDate);
    const category = String(req.body?.category || 'כללי').trim();
    const source_sheet = String(req.body?.source_sheet || 'ידני').trim();
    const is_school_holiday = req.body?.is_school_holiday ? 1 : 0;
    const all_day = is_school_holiday || req.body?.all_day ? 1 : 0;
    const start_time = req.body?.start_time;
    const end_time = req.body?.end_time;
    const class_scope = is_school_holiday ? 'all' : req.body?.class_scope || 'none';
    const class_year = req.body?.class_year;
    const class_parallel = req.body?.class_parallel;
    if (!title) return res.status(400).json({ error: 'כותרת האירוע חסרה' });
    const isValidDate = date => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
      const parsed = new Date(`${date}T00:00:00Z`);
      return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
    };
    if (!isValidDate(startDate) || !isValidDate(endDate) || endDate < startDate)
      return res.status(400).json({ error: 'יש לבחור טווח תאריכים תקין' });
    const dayCount = (Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000 + 1;
    if (dayCount > 366) return res.status(400).json({ error: 'טווח האירוע לא יכול לעלות על שנה' });
    const settingsError = validateCalendarEventSettings({ all_day, start_time, end_time, class_scope, class_year, class_parallel });
    if (settingsError) return res.status(400).json({ error: settingsError });

    let HDate = null;
    try {
      ({ HDate } = await import('@hebcal/core'));
    } catch (_) { /* fallback — hebrew year not critical */ }

    const eventDates = Array.from({ length: dayCount }, (_, index) => addDays(startDate, index));
    const placeholders = eventDates.map(() => '?').join(', ');
    const existing = db.prepare(`
      SELECT event_date FROM calendar_events
      WHERE event_date IN (${placeholders}) AND title = ? AND category = ? AND source_sheet = 'ידני'
      LIMIT 1
    `).get(...eventDates, title, category);
    if (existing) return res.status(409).json({ error: `אירוע עם אותה כותרת כבר קיים בתאריך ${existing.event_date}` });

    const insert = db.prepare(`
      INSERT INTO calendar_events
        (title, event_date, hebrew_year, category, source_sheet, created_at, all_day, start_time, end_time,
         class_scope, class_year, class_parallel, is_school_holiday)
      VALUES (?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertRange = db.transaction(() => eventDates.map(eventDate => {
      const hebrewYear = HDate ? new HDate(new Date(`${eventDate}T12:00:00`)).getFullYear() : 0;
      return insert.run(title, eventDate, hebrewYear, category, source_sheet, all_day, all_day ? null : start_time,
        all_day ? null : end_time, class_scope, class_year || null, class_scope === 'class' ? class_parallel : null,
        is_school_holiday).lastInsertRowid;
    }));
    const ids = insertRange();
    res.status(201).json({ id: ids[0], ids, count: ids.length });
  } catch (err) {
    console.error('calendar-events POST error:', err);
    res.status(500).json({ error: 'שגיאה בשמירת האירוע: ' + (err.message || err) });
  }
});

// מחיקת אירוע ידני
app.delete('/api/calendar-events/:id', (req, res) => {
  if (!getUserPermissions(req.user.role).calendar?.delete) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בלוח השנה' });
  }
  const event = db.prepare('SELECT id FROM calendar_events WHERE id = ? AND source_sheet = ?')
    .get(Number(req.params.id), 'ידני');
  if (!event) return res.status(404).json({ error: 'אירוע לא נמצא' });

  db.prepare('DELETE FROM calendar_events WHERE id = ? AND source_sheet = ?')
    .run(Number(req.params.id), 'ידני');
  res.json({ success: true });
});

app.post('/api/calendar-events/import', xlsxUpload.single('file'), async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (!req.file) return res.status(400).json({ error: 'לא נבחר קובץ אקסל' });
  if (path.extname(req.file.originalname).toLowerCase() !== '.xlsx') {
    return res.status(400).json({ error: 'יש לבחור קובץ Excel מסוג xlsx' });
  }

  let parsed;
  try {
    parsed = await parseCalendarWorkbook(req.file.buffer);
  } catch (error) {
    console.error('Calendar workbook parsing failed:', error);
    return res.status(400).json({ error: 'לא ניתן לקרוא את קובץ האקסל. בדקי שהוא תקין ונסי שוב.' });
  }

  if (!parsed.events.length) {
    return res.status(400).json({
      error: 'לא נמצאו אירועים בלוחות השנה בקובץ',
      warnings: parsed.warnings
    });
  }

  const importEvents = db.transaction(events => {
    const insert = db.prepare(`
      INSERT INTO calendar_events (title, event_date, hebrew_year, category, source_sheet, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (event_date, title, category, source_sheet) DO UPDATE SET
        hebrew_year = excluded.hebrew_year
    `);
    const importedAt = new Date().toISOString();
    for (const event of events) {
      insert.run(event.title, event.event_date, event.hebrew_year, event.category, event.source_sheet, importedAt);
    }
  });

  try {
    importEvents(parsed.events);
  } catch (error) {
    console.error('Calendar workbook import failed:', error);
    return res.status(500).json({ error: 'לא ניתן לשמור את אירועי הקובץ בלוח השנה' });
  }

  res.json({
    imported: parsed.events.length,
    sheets: parsed.sheetCount,
    warnings: parsed.warnings
  });
});

function logActivity(userId, action, itemType, itemId, details = '') {
  db.prepare('INSERT INTO activity_log (user_id, action, item_type, item_id, details) VALUES (?, ?, ?, ?, ?)')
    .run(userId || null, action, itemType, String(itemId), String(details).slice(0, 500));
}

app.get('/api/activity', (req, res) => {
  const permissions = getUserPermissions(req.user.role);
  const limit = Math.min(200, Math.max(10, Number(req.query.limit) || 50));
  const page = Math.max(1, Number(req.query.page) || 1);
  const offset = (page - 1) * limit;
  const filterUser = req.query.user_id ? Number(req.query.user_id) : null;
  const filterType = req.query.item_type ? String(req.query.item_type) : null;
  const filterAction = req.query.action ? String(req.query.action) : null;
  const filterFrom = req.query.date_from ? String(req.query.date_from) : null;
  const filterTo = req.query.date_to ? String(req.query.date_to) : null;

  const conditions = ['1=1'];
  const params = [];

  if (filterUser && req.user.role === 'admin') {
    conditions.push('a.user_id = ?');
    params.push(filterUser);
  }
  if (filterType) { conditions.push('a.item_type = ?'); params.push(filterType); }
  if (filterAction) { conditions.push('a.action = ?'); params.push(filterAction); }
  if (filterFrom) { conditions.push('a.created_at >= ?'); params.push(filterFrom); }
  if (filterTo) { conditions.push("a.created_at < date(?, '+1 day')"); params.push(filterTo); }

  const total = db.prepare(`
    SELECT COUNT(*) AS c FROM activity_log a
    WHERE ${conditions.join(' AND ')}
  `).get(...params).c;

  const rows = db.prepare(`
    SELECT a.id, a.action, a.item_type, a.item_id, a.details, a.created_at,
      u.name AS user_name, u.id AS user_id
    FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
    WHERE ${conditions.join(' AND ')}
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT ? OFFSET ?
  `).all(...params, limit, offset);

  const itemPermissions = {
    student: 'students',
    teacher: 'teachers',
    equipment: 'loans',
    loan: 'loans',
    exam: 'exams',
    schedule: 'schedule',
    calendar: 'calendar',
    page: 'pages',
    message: 'messages',
    fees: 'fees'
  };
  const filtered = rows.filter(row => {
    const feature = itemPermissions[row.item_type];
    return !feature || permissions[feature]?.view;
  });

  // Admin-only: list of users for filter
  const users = req.user.role === 'admin'
    ? db.prepare('SELECT id, name FROM users ORDER BY name').all()
    : [];

  res.json({ rows: filtered, total, page, limit, users });
});

app.get('/api/students/:id_number/activity', (req, res) => {
  if (!getUserPermissions(req.user.role).students?.view) {
    return res.status(403).json({ error: 'אין לך הרשאת צפייה בתלמידות' });
  }
  const student = db.prepare('SELECT id_number FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'התלמידה לא נמצאה' });
  const rows = db.prepare(`
    SELECT a.id, a.action, a.item_type, a.item_id, a.details, a.created_at, u.name AS user_name
    FROM activity_log a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.item_type = 'student' AND a.item_id = ?
    ORDER BY a.created_at DESC, a.id DESC LIMIT 50
  `).all(student.id_number);
  res.json(rows);
});

app.get('/api/favorites', (req, res) => {
  const permissions = getUserPermissions(req.user.role);
  const favorites = db.prepare('SELECT item_type, item_id, created_at FROM user_favorites WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id)
    .filter(item => permissions[getItemFeature(item.item_type)]?.view);
  res.json(favorites);
});

app.post('/api/favorites', (req, res) => {
  const itemType = req.body?.item_type;
  const itemId = String(req.body?.item_id ?? '').trim();
  if (!['student', 'equipment'].includes(itemType) || !itemId || itemId.length > 100) {
    return res.status(400).json({ error: 'פרטי המועדף אינם תקינים' });
  }
  if (!getUserPermissions(req.user.role)[getItemFeature(itemType)]?.view) {
    return res.status(403).json({ error: 'אין לך הרשאת צפייה בפריט זה' });
  }
  const exists = itemType === 'student'
    ? db.prepare('SELECT 1 FROM students WHERE id_number = ?').get(itemId)
    : db.prepare('SELECT 1 FROM equipment WHERE id = ?').get(Number(itemId));
  if (!exists) return res.status(404).json({ error: 'הפריט לא נמצא' });
  db.prepare('INSERT OR IGNORE INTO user_favorites (user_id, item_type, item_id) VALUES (?, ?, ?)')
    .run(req.user.id, itemType, itemId);
  res.status(201).json({ success: true });
});

app.delete('/api/favorites/:item_type/:item_id', (req, res) => {
  db.prepare('DELETE FROM user_favorites WHERE user_id = ? AND item_type = ? AND item_id = ?')
    .run(req.user.id, req.params.item_type, req.params.item_id);
  res.json({ success: true });
});

app.get('/api/notes', (req, res) => {
  const itemType = String(req.query.item_type || '');
  const itemId = String(req.query.item_id || '').trim();
  if (!['student', 'equipment'].includes(itemType) || !itemId) return res.status(400).json({ error: 'יש לבחור פריט' });
  if (!getUserPermissions(req.user.role)[getItemFeature(itemType)]?.view) {
    return res.status(403).json({ error: 'אין לך הרשאת צפייה בפריט זה' });
  }
  res.json(db.prepare(`
    SELECT n.id, n.item_type, n.item_id, n.body, n.created_at, u.name AS author_name
    FROM staff_notes n JOIN users u ON u.id = n.user_id
    WHERE n.item_type = ? AND n.item_id = ? ORDER BY n.created_at DESC, n.id DESC LIMIT 100
  `).all(itemType, itemId));
});

app.post('/api/notes', (req, res) => {
  const itemType = req.body?.item_type;
  const itemId = String(req.body?.item_id ?? '').trim();
  const body = String(req.body?.body ?? '').trim();
  if (!['student', 'equipment'].includes(itemType) || !itemId || itemId.length > 100 || !body || body.length > 2000) {
    return res.status(400).json({ error: 'הערה חייבת לכלול תוכן עד 2000 תווים ולהיות משויכת לפריט' });
  }
  if (!getUserPermissions(req.user.role)[getItemFeature(itemType)]?.view) {
    return res.status(403).json({ error: 'אין לך הרשאת צפייה בפריט זה' });
  }
  const exists = itemType === 'student'
    ? db.prepare('SELECT 1 FROM students WHERE id_number = ?').get(itemId)
    : db.prepare('SELECT 1 FROM equipment WHERE id = ?').get(Number(itemId));
  if (!exists) return res.status(404).json({ error: 'הפריט לא נמצא' });
  const result = db.prepare('INSERT INTO staff_notes (user_id, item_type, item_id, body) VALUES (?, ?, ?, ?)')
    .run(req.user.id, itemType, itemId, body);
  logActivity(req.user.id, 'הוסיפה הערת צוות', itemType, itemId, body.slice(0, 120));
  res.status(201).json({ id: result.lastInsertRowid });
});

app.get('/api/reports/loans.csv', (req, res) => {
  const rows = db.prepare(`
    SELECT l.id, e.name AS equipment, e.barcode, l.borrower_name, l.borrower_id_number,
      l.borrower_phone, l.loan_date, l.expected_return, l.actual_return, l.loan_type, l.payment_status
    FROM loans l JOIN equipment e ON e.id = l.equipment_id ORDER BY l.loan_date DESC
  `).all();
  const fields = ['id', 'equipment', 'barcode', 'borrower_name', 'borrower_id_number', 'borrower_phone', 'loan_date', 'expected_return', 'actual_return', 'loan_type', 'payment_status'];
  const csvCell = value => `"${String(value ?? '').replace(/"/g, '"')}"`;
  const csv = '\uFEFF' + [fields, ...rows.map(row => fields.map(key => row[key]))].map(row => row.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="loans-report.csv"');
  res.send(csv);
});

app.get('/api/messages/users', (req, res) => {
  res.json(db.prepare(`
    SELECT id, name, role FROM users
    WHERE active = 1 AND id != ?
    ORDER BY name
  `).all(req.user.id));
});

// קבלת כל נמעני קבוצת הודעות (לצורך "השב לכולם")
app.get('/api/messages/group/:group_id/recipients', (req, res) => {
  const groupId = req.params.group_id;
  const member = db.prepare('SELECT 1 FROM messages WHERE group_id = ? AND (sender_id = ? OR recipient_id = ?)').get(groupId, req.user.id, req.user.id);
  if (!member) return res.status(404).json({ error: 'קבוצת ההודעות לא נמצאה' });
  const rows = db.prepare(`
    SELECT DISTINCT recipient_id AS id, u.name
    FROM messages m JOIN users u ON u.id = m.recipient_id
    WHERE m.group_id = ? AND m.recipient_id != ?
    UNION
    SELECT DISTINCT sender_id AS id, u.name
    FROM messages m JOIN users u ON u.id = m.sender_id
    WHERE m.group_id = ? AND m.sender_id != ?
  `).all(groupId, req.user.id, groupId, req.user.id);
  res.json(rows);
});

// ?? Dashboard stats — endpoint ייעודי לדשבורד (קריאה אחת במקום 4) ??
app.get('/api/stats', (req, res) => {
  const permissions = getUserPermissions(req.user.role);
  const today = todayInIsrael();
  const weekStart = getWeekStart(today);
  const weekEnd = addDays(weekStart, 4);
  const stats = {};

  if (permissions.students?.view) {
    stats.totalStudents = db.prepare("SELECT COUNT(*) AS c FROM students WHERE year != 'בוגרות' OR year IS NULL").get().c;
  }

  if (permissions.messages?.view) {
    stats.unreadMessages = db.prepare(
      'SELECT COUNT(*) AS c FROM messages WHERE recipient_id = ? AND read_at IS NULL'
    ).get(req.user.id).c;
  }

  if (permissions.schedule?.view) {
    // שיעורים השבוע (כיתות + מסלולים)
    stats.lessonsThisWeek = db.prepare(
      'SELECT COUNT(*) AS c FROM schedule_slots WHERE week_start = ?'
    ).get(weekStart).c;
    const trackLessons = db.prepare(
      'SELECT COUNT(*) AS c FROM track_schedule_slots'
    ).get().c;
    stats.lessonsThisWeek += trackLessons;
  }

  if (permissions.attendance?.view) {
    // אחוז נוכחות השבוע
    const totalRecords = db.prepare(`
      SELECT COUNT(*) AS c FROM attendance_records ar
      JOIN attendance_sessions s ON s.id = ar.session_id
      WHERE s.lesson_date >= ? AND s.lesson_date <= ?
    `).get(weekStart, weekEnd).c;
    const presentRecords = db.prepare(`
      SELECT COUNT(*) AS c FROM attendance_records ar
      JOIN attendance_sessions s ON s.id = ar.session_id
      WHERE s.lesson_date >= ? AND s.lesson_date <= ? AND ar.status = 'present'
    `).get(weekStart, weekEnd).c;
    stats.attendancePercent = totalRecords > 0 ? Math.round(presentRecords / totalRecords * 100) : null;
    stats.attendanceSessions = db.prepare(
      'SELECT COUNT(*) AS c FROM attendance_sessions WHERE lesson_date >= ? AND lesson_date <= ?'
    ).get(weekStart, weekEnd).c;
  }

  res.json(stats);
});

// ?? Birthdays today — דשבורד: ברכת יום הולדת קטנה בהירו ??
app.get('/api/birthdays-today', (req, res) => {
  if (!getUserPermissions(req.user.role).students?.view) return res.json([]);
  // birth_date מאוחסן כ-YYYY-MM-DD. משווים רק חודש-יום כדי לתפוס את היום בכל שנה.
  const md = new Date().toISOString().split('T')[0].slice(5);
  const rows = db.prepare(`
    SELECT id_number, name, year, parallel FROM students
    WHERE birth_date IS NOT NULL AND birth_date != ''
      AND substr(birth_date, 6) = ?
    ORDER BY name
  `).all(md);
  res.json(rows);
});

app.get('/api/messages/unread-count', (req, res) => {
  const { count } = db.prepare(`
    SELECT COUNT(*) AS count FROM messages
    WHERE recipient_id = ? AND read_at IS NULL
  `).get(req.user.id);
  res.json({ count });
});

app.get('/api/messages', (req, res) => {
  const now = new Date().toISOString();
  // mark-as-read רק כשמועבר ?markRead=1 (מהפרונטאנד בעת פתיחת הדף בפועל)
  if (req.query.markRead === '1') {
    db.prepare('UPDATE messages SET read_at = ? WHERE recipient_id = ? AND read_at IS NULL')
      .run(now, req.user.id);
  }
  const messages = db.prepare(`
    SELECT m.id, m.sender_id, m.recipient_id, sender.name AS sender_name,
      recipient.name AS recipient_name, m.body, m.created_at, m.read_at, m.edited_at, m.group_id,
      a.filename AS attachment_name, m.reply_to_id, original.body AS reply_to_body,
      original_sender.name AS reply_to_sender_name
    FROM messages m
    LEFT JOIN message_attachments a ON a.message_id = m.id
    LEFT JOIN messages original ON original.id = m.reply_to_id
    LEFT JOIN users original_sender ON original_sender.id = original.sender_id
    JOIN users sender ON sender.id = m.sender_id
    JOIN users recipient ON recipient.id = m.recipient_id
    WHERE m.sender_id = ? OR m.recipient_id = ?
    ORDER BY m.created_at DESC, m.id DESC
    LIMIT 300
  `).all(req.user.id, req.user.id);

  // שאילתה אחת לכל ה-reactions במקום N+1
  if (!messages.length) return res.json([]);
  const ids = messages.map(m => m.id);
  const placeholders = ids.map(() => '?').join(',');
  const allReactions = db.prepare(`
    SELECT r.message_id, r.user_id, r.emoji, u.name AS user_name
    FROM message_reactions r JOIN users u ON u.id = r.user_id
    WHERE r.message_id IN (${placeholders})
    ORDER BY r.created_at
  `).all(...ids);

  // קיבוץ reactions לפי message_id
  const reactionsMap = new Map();
  for (const r of allReactions) {
    if (!reactionsMap.has(r.message_id)) reactionsMap.set(r.message_id, []);
    reactionsMap.get(r.message_id).push(r);
  }

  res.json(messages.map(m => ({ ...m, reactions: reactionsMap.get(m.id) || [] })));
});

app.get('/api/messages/:id/attachment', (req, res) => {
  const attachment = findAttachment(db, req.params.id, req.user.id);
  if (!attachment) return res.status(404).json({ error: 'הקובץ לא נמצא' });
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.attachment(attachment.filename);
  res.type(attachment.content_type);
  res.send(attachment.data);
});

app.post('/api/messages', attachmentUpload, (req, res) => {
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 4000) {
    return res.status(400).json({ error: 'יש לכתוב הודעה עד 4000 תווים' });
  }
  let recipientIds = [];
  if (Array.isArray(req.body?.recipient_ids)) {
    recipientIds = req.body.recipient_ids.map(Number).filter(id => Number.isInteger(id) && id !== req.user.id);
  } else if (req.body?.recipient_id) {
    const single = Number(req.body.recipient_id);
    if (Number.isInteger(single) && single !== req.user.id) recipientIds = [single];
  }
  if (!recipientIds.length) return res.status(400).json({ error: 'יש לבחור לפחות נמענת אחת' });
  const activeIds = db.prepare(`SELECT id FROM users WHERE id IN (${recipientIds.map(() => '?').join(',')}) AND active = 1`)
    .all(...recipientIds).map(u => u.id);
  if (!activeIds.length) return res.status(400).json({ error: 'הנמענות שנבחרו אינן פעילות במערכת' });
  let replyToId = null;
  if (req.body?.reply_to_id !== undefined && req.body.reply_to_id !== null) {
    const value = req.body.reply_to_id;
    if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') {
      return res.status(400).json({ error: 'ההודעה המקורית אינה תקינה' });
    }
    const target = findReplyTarget(db, Number(value), req.user.id, recipientIds);
    if (!target) return res.status(400).json({ error: 'לא ניתן להשיב להודעה זו לנמענות שנבחרו' });
    replyToId = target.id;
  }
  const now = new Date().toISOString();
  const insertMsg = db.prepare('INSERT INTO messages (sender_id, recipient_id, body, created_at, group_id, reply_to_id) VALUES (?, ?, ?, ?, ?, ?)');
  const groupId = activeIds.length > 1 ? `grp-${req.user.id}-${randomBytes(16).toString('hex')}` : null;
  const ids = db.transaction(() => activeIds.map(rid => {
    const id = insertMsg.run(req.user.id, rid, body, now, groupId, replyToId).lastInsertRowid;
    if (req.file) insertAttachment(db, id, req.file);
    return id;
  }))();
  res.status(201).json({ id: ids[0], ids, group_id: groupId });
});

app.put('/api/messages/:id', (req, res) => {
  const messageId = Number(req.params.id);
  const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
  if (!body || body.length > 4000) return res.status(400).json({ error: 'תוכן ההודעה חסר או ארוך מ-4000 תווים' });
  if (!editOwnMessage(db, messageId, req.user.id, body, new Date().toISOString())) {
    return res.status(404).json({ error: 'ההודעה לא נמצאה או שאין לך הרשאה לערוך אותה' });
  }
  res.json({ success: true });
});

app.post('/api/messages/:id/reactions', (req, res) => {
  const messageId = Number(req.params.id);
  const emoji = req.body?.emoji;
  const message = db.prepare(`
    SELECT id FROM messages WHERE id = ? AND (sender_id = ? OR recipient_id = ?)
  `).get(messageId, req.user.id, req.user.id);
  if (!message) return res.status(404).json({ error: 'ההודעה לא נמצאה' });
  if (!allowedMessageReactions.has(emoji)) {
    return res.status(400).json({ error: 'תגובת האימוג׳י אינה נתמכת' });
  }
  const existing = db.prepare(`
    SELECT 1 FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?
  `).get(messageId, req.user.id, emoji);
  if (existing) {
    db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
      .run(messageId, req.user.id, emoji);
    return res.json({ added: false });
  }
  db.prepare(`
    INSERT INTO message_reactions (message_id, user_id, emoji, created_at)
    VALUES (?, ?, ?, ?)
  `).run(messageId, req.user.id, emoji, new Date().toISOString());
  res.json({ added: true });
});

app.get('/api/tasks', (req, res) => {
  const { from, to } = req.query;
  const validDate = value => typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) &&
    new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
  if ((from !== undefined && !validDate(from)) || (to !== undefined && !validDate(to))) {
    return res.status(400).json({ error: 'טווח התאריכים אינו תקין' });
  }
  const fromDate = from || null;
  const toDate = to || null;
  const tasks = db.prepare(`
    SELECT pt.id, pt.user_id, pt.source_message_id, pt.title, pt.due_date,
      pt.start_time, pt.end_time,
      pt.completed_at IS NOT NULL AS completed, pt.completed_at, pt.created_at,
      pt.visibility, u.name AS creator_name
    FROM personal_tasks pt
    JOIN users u ON u.id = pt.user_id
    WHERE (pt.user_id = ? OR pt.visibility = 'public'
      OR pt.id IN (SELECT task_id FROM task_shares WHERE user_id = ?))
      AND (? IS NULL OR pt.due_date >= ?) AND (? IS NULL OR pt.due_date <= ?)
    ORDER BY pt.due_date, pt.completed_at IS NOT NULL, pt.id DESC
  `).all(req.user.id, req.user.id, fromDate, fromDate, toDate, toDate);
  const enriched = tasks.map(task => {
    if (task.visibility === 'shared') {
      const sharedWith = db.prepare(`
        SELECT u.id, u.name FROM task_shares ts JOIN users u ON u.id = ts.user_id WHERE ts.task_id = ?
      `).all(task.id);
      return { ...task, shared_with: sharedWith, completed: Boolean(task.completed) };
    }
    return { ...task, completed: Boolean(task.completed) };
  });
  res.json(enriched);
});

// יצירת משימה ישירות (ללא הודעה) — לשימוש מלוח השנה
app.post('/api/tasks', (req, res) => {
  const title = String(req.body?.title || '').trim();
  const dueDate = req.body?.due_date;
  const startTime = req.body?.start_time || null;
  const endTime = req.body?.end_time || null;
  const rawVisibility = String(req.body?.visibility || 'private');
  const visibility = ['private', 'public', 'shared'].includes(rawVisibility) ? rawVisibility : 'private';
  const sharedUserIds = Array.isArray(req.body?.shared_user_ids)
    ? [...new Set(req.body.shared_user_ids.map(Number).filter(n => Number.isFinite(n) && n > 0))]
    : [];
  if (!title || title.length > 200) return res.status(400).json({ error: 'כותרת המשימה חסרה או ארוכה מדי' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate || '') ||
    Number.isNaN(Date.parse(`${dueDate}T12:00:00Z`)) ||
    new Date(`${dueDate}T12:00:00Z`).toISOString().slice(0, 10) !== dueDate) {
    return res.status(400).json({ error: 'יש לבחור תאריך יעד תקין' });
  }
  const timeError = validateOptionalTimeRange(startTime, endTime);
  if (timeError) return res.status(400).json({ error: timeError });

  const tx = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO personal_tasks (user_id, source_message_id, title, due_date, start_time, end_time, visibility, created_at)
      VALUES (?, NULL, ?, ?, ?, ?, ?, ?)
    `).run(req.user.id, title, dueDate, startTime, endTime, visibility, new Date().toISOString());

    const taskId = result.lastInsertRowid;
    const validShares = visibility === 'shared' && sharedUserIds.length
      ? sharedUserIds.filter(uid => db.prepare('SELECT 1 FROM users WHERE id = ? AND active = 1').get(uid))
      : [];
    if (validShares.length) {
      const shareStmt = db.prepare('INSERT OR IGNORE INTO task_shares (task_id, user_id) VALUES (?, ?)');
      for (const uid of validShares) shareStmt.run(taskId, uid);
    }
    return taskId;
  });

  const taskId = tx();
  const task = db.prepare(`
    SELECT pt.id, pt.user_id, pt.source_message_id, pt.title, pt.due_date,
      pt.start_time, pt.end_time,
      pt.completed_at IS NOT NULL AS completed, pt.completed_at, pt.created_at,
      pt.visibility, u.name AS creator_name
    FROM personal_tasks pt JOIN users u ON u.id = pt.user_id
    WHERE pt.id = ?
  `).get(taskId);
  let sharedWith = [];
  if (task.visibility === 'shared') {
    sharedWith = db.prepare(`
      SELECT u.id, u.name FROM task_shares ts JOIN users u ON u.id = ts.user_id WHERE ts.task_id = ?
    `).all(taskId);
  }
  res.status(201).json({ ...task, shared_with: sharedWith, completed: Boolean(task.completed) });
});

// עדכון תאריך משימה (גרירה בלוח)
app.patch('/api/tasks/:id/due-date', (req, res) => {
  const dueDate = req.body?.due_date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate || '') ||
    Number.isNaN(Date.parse(`${dueDate}T12:00:00Z`)) ||
    new Date(`${dueDate}T12:00:00Z`).toISOString().slice(0, 10) !== dueDate) {
    return res.status(400).json({ error: 'תאריך לא תקין' });
  }
  const task = db.prepare('SELECT id FROM personal_tasks WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id);
  if (!task) return res.status(404).json({ error: 'המשימה לא נמצאה' });
  db.prepare('UPDATE personal_tasks SET due_date = ? WHERE id = ?').run(dueDate, task.id);
  res.json({ success: true });
});

// מחיקת משימה
app.delete('/api/tasks/:id', (req, res) => {
  const task = db.prepare('SELECT id FROM personal_tasks WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id);
  if (!task) return res.status(404).json({ error: 'המשימה לא נמצאה' });
  db.prepare('DELETE FROM personal_tasks WHERE id = ?').run(task.id);
  res.json({ success: true });
});

app.post('/api/messages/:id/tasks', (req, res) => {
  const messageId = Number(req.params.id);
  const dueDate = req.body?.due_date;
  const startTime = req.body?.start_time || null;
  const endTime = req.body?.end_time || null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate || '') ||
    Number.isNaN(Date.parse(`${dueDate}T12:00:00Z`)) ||
    new Date(`${dueDate}T12:00:00Z`).toISOString().slice(0, 10) !== dueDate) {
    return res.status(400).json({ error: 'יש לבחור תאריך יעד תקין' });
  }
  const timeError = validateOptionalTimeRange(startTime, endTime);
  if (timeError) return res.status(400).json({ error: timeError });
  const message = db.prepare(`
    SELECT id, body FROM messages
    WHERE id = ? AND (sender_id = ? OR recipient_id = ?)
  `).get(messageId, req.user.id, req.user.id);
  if (!message) return res.status(404).json({ error: 'ההודעה לא נמצאה' });
  const title = message.body.trim() || 'משימה מהודעה';
  const result = db.prepare(`
    INSERT INTO personal_tasks (user_id, source_message_id, title, due_date, start_time, end_time, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, source_message_id) DO UPDATE SET
      due_date = excluded.due_date, start_time = excluded.start_time, end_time = excluded.end_time
  `).run(req.user.id, messageId, title, dueDate, startTime, endTime, new Date().toISOString());
  const task = db.prepare(`
    SELECT id, user_id, source_message_id, title, due_date,
      start_time, end_time,
      completed_at IS NOT NULL AS completed, completed_at, created_at
    FROM personal_tasks WHERE user_id = ? AND source_message_id = ?
  `).get(req.user.id, messageId);
  res.status(result.changes ? 201 : 200).json({ ...task, completed: Boolean(task.completed) });
});

app.patch('/api/tasks/:id/completion', (req, res) => {
  if (typeof req.body?.completed !== 'boolean') {
    return res.status(400).json({ error: 'מצב ביצוע המשימה אינו תקין' });
  }
  const task = db.prepare('SELECT id FROM personal_tasks WHERE id = ? AND user_id = ?')
    .get(Number(req.params.id), req.user.id);
  if (!task) return res.status(404).json({ error: 'המשימה לא נמצאה' });
  db.prepare('UPDATE personal_tasks SET completed_at = ? WHERE id = ? AND user_id = ?')
    .run(req.body.completed ? new Date().toISOString() : null, task.id, req.user.id);
  res.json({ success: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({
    ...req.user,
    ...(seminarHooks.userInfo ? seminarHooks.userInfo(req.user) : {}),
    role_name: getRoleName(req.user.role),
    permissions: getUserPermissions(req.user.role)
  });
});

// ── Online users — מי נמצאת במערכת כרגע ──────────────────────
app.get('/api/users/online', (req, res) => {
  const now = new Date();
  const activeThreshold = new Date(now.getTime() - 5 * 60 * 1000).toISOString();
  const users = db.prepare(`
    SELECT u.id, u.name, u.role, r.name AS role_name,
      MAX(s.expires_at) AS last_session,
      MAX(s.last_seen) AS last_seen
    FROM users u
    LEFT JOIN system_roles r ON r.role_key = u.role
    LEFT JOIN sessions s ON s.user_id = u.id AND s.expires_at > ?
    WHERE u.active = 1
    GROUP BY u.id
    ORDER BY u.name
  `).all(now.toISOString());
  res.json(users.map(u => ({
    id: u.id,
    name: u.name,
    role_name: u.role_name || u.role,
    status: !u.last_session ? 'offline'
      : u.last_seen && u.last_seen >= activeThreshold ? 'active'
      : 'idle'
  })));
});

app.get('/api/users', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  res.json(db.prepare(`
    SELECT u.id, u.name, u.email, u.role, r.name AS role_name, u.active, u.created_at, u.coordinator_track
    FROM users u LEFT JOIN system_roles r ON r.role_key = u.role ORDER BY u.name
  `).all());
});

app.get('/api/roles', (req, res) => {
  res.json(db.prepare('SELECT role_key, name, is_system FROM system_roles ORDER BY is_system DESC, name COLLATE NOCASE').all());
});

app.post('/api/users', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = req.body?.password;
  const role = req.body?.role;
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ error: 'נא להזין שם ואימייל תקין' });
  }
  if (typeof role !== 'string' || !db.prepare('SELECT 1 FROM system_roles WHERE role_key = ?').get(role)) {
    return res.status(400).json({ error: 'תפקיד לא תקין' });
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: 'הסיסמה חייבת להכיל 12 עד 128 תווים' });
  }
  const { salt, hash } = hashPassword(password);
  try {
    const result = db.prepare(`
      INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `).run(name, email, salt, hash, role, new Date().toISOString());
    res.status(201).json({ id: result.lastInsertRowid });
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_UNIQUE') {
      return res.status(409).json({ error: 'כבר קיים חשבון עם האימייל הזה' });
    }
    throw error;
  }
});

app.put('/api/users/:id', (req, res) => {
  const id = Number(req.params.id);
  const user = db.prepare('SELECT id, role, active FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'המשתמשת לא נמצאה' });

  const role = req.body?.role;
  const active = req.body?.active;
  if (typeof role !== 'string' || !db.prepare('SELECT 1 FROM system_roles WHERE role_key = ?').get(role) || typeof active !== 'boolean') {
    return res.status(400).json({ error: 'נתוני החשבון אינם תקינים' });
  }
  if (id === req.user.id && (!active || role !== 'admin')) {
    return res.status(400).json({ error: 'לא ניתן לשנות או להשבית את חשבון המנהלת המחוברת' });
  }

  if (user.role === 'admin' && user.active && (!active || role !== 'admin')) {
    const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1").get().count;
    if (activeAdmins <= 1) return res.status(400).json({ error: 'חייבת להישאר לפחות מנהלת מערכת פעילה אחת' });
  }

  db.prepare('UPDATE users SET role = ?, active = ?, coordinator_track = ? WHERE id = ?')
    .run(role, Number(active), ['admin','secretary','laborant'].includes(role) ? null : (req.body?.coordinator_track || null), id);
  if (!active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  res.json({ success: true });
});

// עדכון פרטי משתמשת (שם, אימייל)
app.patch('/api/users/:id', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT id FROM users WHERE id = ?').get(id);
  if (!existing) return res.status(404).json({ error: 'המשתמשת לא נמצאה' });

  const name  = String(req.body?.name  || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  if (!name)                                          return res.status(400).json({ error: 'שם חובה' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))    return res.status(400).json({ error: 'אימייל לא תקין' });

  try {
    db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(name, email, id);
    res.json({ success: true });
  } catch (e) {
    if (e.code === 'SQLITE_CONSTRAINT_UNIQUE') return res.status(409).json({ error: 'אימייל זה כבר בשימוש' });
    throw e;
  }
});

// מחיקת משתמשת
app.delete('/api/users/:id', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: 'לא ניתן למחוק את החשבון המחובר' });

  const user = db.prepare('SELECT role, active FROM users WHERE id = ?').get(id);
  if (!user) return res.status(404).json({ error: 'המשתמשת לא נמצאה' });

  if (user.role === 'admin' && user.active) {
    const activeAdmins = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND active = 1").get().count;
    if (activeAdmins <= 1) return res.status(400).json({ error: 'חייבת להישאר לפחות מנהלת מערכת פעילה אחת' });
  }

  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  logActivity(req.user.id, 'מחיקה קבועה של משתמשת', 'user', id, user.role);
  res.json({ success: true });
});

app.post('/api/users/:id/password', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  const id = Number(req.params.id);
  const password = req.body?.password;
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ error: 'מזהה משתמשת לא תקין' });
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return res.status(404).json({ error: 'המשתמשת לא נמצאה' });
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return res.status(400).json({ error: 'הסיסמה חייבת להכיל 12 עד 128 תווים' });
  }
  const { salt, hash } = hashPassword(password);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  })();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ success: true });
});

app.post('/api/users/:id/reset-password', (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(id)) return res.status(404).json({ error: 'המשתמשת לא נמצאה' });
  if (id === req.user.id) return res.status(400).json({ error: 'לא ניתן לאפס את הסיסמה של החשבון המחובר' });
  // Characters without look-alikes (no 0/O, 1/l/I) so it is easy to read out
  const alphabet = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(16);
  const temporary = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
  const { salt, hash } = hashPassword(temporary);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(salt, hash, id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  })();
  res.setHeader('Cache-Control', 'no-store');
  res.json({ password: temporary });
});

app.post('/api/upload', upload.single('image'), (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (!req.file) return res.status(400).json({ error: 'לא נבחר קובץ' });
  registerUploadedFile(req.file, 'equipment');
  res.json({ url: `/uploads/${req.file.filename}` });
});

db.exec(`
  CREATE TABLE IF NOT EXISTS equipment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    barcode TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT,
    subcategory TEXT,
    description TEXT,
    image_url TEXT,
    rental_price_per_day REAL DEFAULT 0,
    overdue_price_per_day REAL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    equipment_id INTEGER NOT NULL,
    borrower_name TEXT NOT NULL,
    borrower_phone TEXT,
    loan_date TEXT NOT NULL,
    expected_return TEXT NOT NULL,
    actual_return TEXT,
    notes TEXT,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    icon TEXT DEFAULT '??',
    parent_id INTEGER DEFAULT NULL
  );
`);

db.prepare("UPDATE equipment SET image_url = REPLACE(image_url, 'http://localhost:3000', '') WHERE image_url LIKE 'http://localhost:3000/uploads/%'").run();

// Migration: add new loan columns if missing
const loanCols = db.prepare("PRAGMA table_info(loans)").all().map((c) => c.name);
const newLoanCols = [
  ['loan_type', "ALTER TABLE loans ADD COLUMN loan_type TEXT DEFAULT 'loan'"],
  ['price_per_day', "ALTER TABLE loans ADD COLUMN price_per_day REAL DEFAULT 0"],
  ['card_last4', "ALTER TABLE loans ADD COLUMN card_last4 TEXT"],
  ['card_expiry', "ALTER TABLE loans ADD COLUMN card_expiry TEXT"],
  ['card_holder', "ALTER TABLE loans ADD COLUMN card_holder TEXT"],
  ['payment_status', "ALTER TABLE loans ADD COLUMN payment_status TEXT DEFAULT 'pending'"],
  ['track', "ALTER TABLE loans ADD COLUMN track TEXT"],
  ['location', "ALTER TABLE loans ADD COLUMN location TEXT"],
  ['borrower_id_number', "ALTER TABLE loans ADD COLUMN borrower_id_number TEXT"],
  ['deposit_check', "ALTER TABLE loans ADD COLUMN deposit_check INTEGER DEFAULT 0"],
  ['deposit_scan_url', "ALTER TABLE loans ADD COLUMN deposit_scan_url TEXT"],
  ['hebrew_year', "ALTER TABLE loans ADD COLUMN hebrew_year TEXT"],
];
newLoanCols.forEach(([col, sql]) => { if (!loanCols.includes(col)) db.exec(sql); });

const categoryCols = db.prepare("PRAGMA table_info(categories)").all().map((c) => c.name);
if (!categoryCols.includes('parent_id')) db.exec('ALTER TABLE categories ADD COLUMN parent_id INTEGER DEFAULT NULL');

// Migration: rename singular categories to plural
const renameMap = [['מצלמה','מצלמות'],['עדשה','עדשות'],['חצובה','חצובות']];
renameMap.forEach(([from, to]) => {
  db.prepare('UPDATE categories SET name=? WHERE name=?').run(to, from);
  db.prepare('UPDATE equipment SET category=? WHERE category=?').run(to, from);
});

db.prepare("UPDATE equipment SET category='ציוד צילום', subcategory='מצלמות אישיות' WHERE category='מצלמות אישיות'").run();

// Migration: add equipment columns if missing
const cols = db.prepare("PRAGMA table_info(equipment)").all();
const eqColNames = cols.map(c => c.name);
if (!eqColNames.includes('subcategory')) db.exec('ALTER TABLE equipment ADD COLUMN subcategory TEXT');
if (!eqColNames.includes('rental_price_per_day')) db.exec('ALTER TABLE equipment ADD COLUMN rental_price_per_day REAL DEFAULT 0');
if (!eqColNames.includes('overdue_price_per_day')) db.exec('ALTER TABLE equipment ADD COLUMN overdue_price_per_day REAL DEFAULT 0');
if (!eqColNames.includes('created_at')) {
  // SQLite לא מאפשר DEFAULT עם ביטוי ב-ALTER TABLE — מוסיפים טור ריק וממלאים בנפרד
  db.exec('ALTER TABLE equipment ADD COLUMN created_at TEXT');
  db.exec("UPDATE equipment SET created_at = datetime('now') WHERE created_at IS NULL");
}
initializeEquipmentMaintenance(db);
registerEquipmentMaintenanceRoutes(app, db);

// Admin middleware helper (for backup routes)
function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  }
  next();
}

// Register backup management routes
registerBackupRoutes(app, db, {
  dataDir,
  requireAdmin: [authenticate, requireAdmin],
  createBackupFn: () => createBackup({ db, dataDir })
});

// Register iCal integration routes
registerICalRoutes(app, db, { authenticate });

const defaultCategories = [
  ['ציוד צילום','??', null],
  ['מצלמות','??', null],
  ['עדשות','??', null],
  ['תאורה','??', null],
  ['שמע','???', null],
  ['חצובות','??', null],
  ['גימבל','??', null],
  ['נק','??', null],
  ['אחר','??', null],
  ['מחשבים ניידים','???', null],
  ['מחשב נייד','??', null],
];
const ins = db.prepare('INSERT OR IGNORE INTO categories (name, icon, parent_id) VALUES (?, ?, ?)');
defaultCategories.forEach(([n, i, p]) => ins.run(n, i, p));

const photoGroupId = db.prepare("SELECT id FROM categories WHERE name = 'ציוד צילום'").get()?.id;
if (photoGroupId) {
  db.prepare("UPDATE categories SET parent_id = ? WHERE name IN ('מצלמות','עדשות','תאורה','שמע','חצובות','גימבל','נק','אחר','מצלמות אישיות') AND parent_id IS NULL").run(photoGroupId);
}
const laptopGroupId = db.prepare("SELECT id FROM categories WHERE name = 'מחשבים ניידים'").get()?.id;
if (laptopGroupId) {
  db.prepare("UPDATE categories SET parent_id = ? WHERE name = 'מחשב נייד' AND parent_id IS NULL").run(laptopGroupId);
}

const legacyPhotoCategory = db.prepare("SELECT id FROM categories WHERE name = 'מצלמות אישיות'").get()?.id;
if (legacyPhotoCategory && photoGroupId) {
  db.prepare("UPDATE categories SET parent_id = ? WHERE id = ?").run(photoGroupId, legacyPhotoCategory);
}

// ?? Students ???????????????????????????????????????????????
db.exec(`
  CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    id_number TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    phone TEXT,
    track TEXT,
    year TEXT,
    birth_date TEXT,
    address TEXT
  );
`);

const messageCols = db.prepare('PRAGMA table_info(messages)').all().map(c => c.name);
if (!messageCols.includes('edited_at')) db.exec('ALTER TABLE messages ADD COLUMN edited_at TEXT');
if (!messageCols.includes('group_id'))  db.exec('ALTER TABLE messages ADD COLUMN group_id TEXT');
initializeMessageReplies(db);
initializeMessageAttachments(db);

// Migration: coordinator_track לטבלת users
const userColsCheck = db.prepare('PRAGMA table_info(users)').all().map(c => c.name);
if (!userColsCheck.includes('coordinator_track')) db.exec('ALTER TABLE users ADD COLUMN coordinator_track TEXT');
const studentCols = db.prepare('PRAGMA table_info(students)').all().map((c) => c.name);
const studentColNames = db.prepare('PRAGMA table_info(students)').all().map(c => c.name);
if (!studentColNames.includes('photo_url')) db.exec('ALTER TABLE students ADD COLUMN photo_url TEXT');
if (!studentCols.includes('birth_date')) db.exec('ALTER TABLE students ADD COLUMN birth_date TEXT');
if (!studentCols.includes('birth_date_hebrew')) db.exec('ALTER TABLE students ADD COLUMN birth_date_hebrew TEXT');
if (!studentCols.includes('address')) db.exec('ALTER TABLE students ADD COLUMN address TEXT');
if (!studentCols.includes('phone_code')) db.exec('ALTER TABLE students ADD COLUMN phone_code TEXT');
if (!studentCols.includes('extra_data')) db.exec("ALTER TABLE students ADD COLUMN extra_data TEXT NOT NULL DEFAULT '{}'");
if (!studentCols.includes('marital_status')) db.exec('ALTER TABLE students ADD COLUMN marital_status TEXT');
if (!studentCols.includes('married_name'))   db.exec('ALTER TABLE students ADD COLUMN married_name TEXT');
if (!studentCols.includes('personal_phone')) db.exec('ALTER TABLE students ADD COLUMN personal_phone TEXT');
if (!studentCols.includes('graduate_address')) db.exec('ALTER TABLE students ADD COLUMN graduate_address TEXT');
if (!studentCols.includes('wedding_date'))   db.exec('ALTER TABLE students ADD COLUMN wedding_date TEXT');
if (!studentCols.includes('wedding_venue'))  db.exec('ALTER TABLE students ADD COLUMN wedding_venue TEXT');
if (!studentCols.includes('engagement_date')) db.exec('ALTER TABLE students ADD COLUMN engagement_date TEXT');
initializeStudentPromotionSchema(db);

initializeWeddings(db);
initializePushNotifications(db);
initializeStudentFees(db);
initializePaymentSchema(db);
initializeUserActivity(db);

const paymentConfig = paymentConfigFromEnv();
const payments = createPaymentService(db, createPaymentProvider(paymentConfig));
registerPublicPaymentPages(app, payments);
console.log(`Payments: ${paymentConfig.provider}${paymentConfig.provider === 'mock' ? ' (test mode - no real charges)' : ''}`);
function paymentPublicBase(req) {
  return paymentConfig.publicBaseUrl || `${req.protocol}://${req.get('host')}`;
}

const presence = createPresenceTracker(db, {
  featureLabels: Object.fromEntries(PERMISSION_CATALOG.map(({ key, label }) => [key, label]))
});
presence.purgeOld();

// סדר שמות תלמידות ל"שם משפחה ראשי". רץ בכל הפעלה ולא מחדש כלום אם הכול כבר מסודר;
// לפני ניסוי ראשון נשמר עותק של המסד בתיקיית backups.
function reorderStudentNames() {
  const pending = countStudentsToReorder(db);
  if (!pending) return 0;
  const backupsDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupsDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupsDir, `before-family-name-order-${stamp}.db`);
  db.prepare('VACUUM INTO ?').run(backupFile);
  const changed = normalizeStudentNameOrder(db);
  console.log(`Student names reordered to family-first: ${changed} (backup: ${backupFile})`);
  return changed;
}
reorderStudentNames();

function refreshWeddingStatuses() {
  updateDueWeddings(db, todayInIsrael());
}
refreshWeddingStatuses();
// בבדיקות אין עדכון מחזורי: הבדיקה סוגרת את מסד הנתונים, והטיימר היה ממשיך לנסות לכתוב אליו
if (process.env.NODE_ENV !== 'test') {
  setInterval(() => {
    if (!db.open) return;
    try { refreshWeddingStatuses(); }
    catch (error) { console.error('Wedding status update failed:', error); }
  }, 60 * 1000).unref();
}

function parseExtraData(rawValue) {
  if (!rawValue) return {};
  if (typeof rawValue === 'object') return rawValue;
  try {
    const parsed = JSON.parse(String(rawValue));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function buildStudentClassName(year, parallel) {
  const normalizedYear = String(year || '').trim();
  if (normalizedYear === 'ג') return null;
  if (normalizedYear === 'ד') return buildClassName('עולה לשנה א׳', parallel) || null;
  return buildClassName(year, parallel) || null;
}

function mapStudentRow(row) {
  if (!row) return row;
  const extraData = parseExtraData(row.extra_data);
  return {
    ...row,
    // שנת גמר — רק לבוגרות, לפי הקידום האחרון ל"בוגרות"
    graduate_year: String(row.year || '').trim() === 'בוגרות'
      ? graduateYearFor(db, row.id_number)
      : null,
    class_name: String(row.year || '').trim() === 'ג'
      ? null
      : (buildStudentClassName(row.year, row.parallel) || String(row.class_name || '').trim()),
    track: row.track ? splitTrackValues(row.track).join(' / ') : row.track,
    birth_date: normalizeBirthDate(row.birth_date ||
      extraData['ת. לידה לועזי'] || extraData['תאריך לידה לועזי'] ||
      extraData['ת. לידה'] || extraData['ת.לידה'] || extraData['תאריך לידה'] ||
      extraData.birth_date || extraData.date_of_birth),
    birth_date_hebrew: normalizeHebrewBirthDate(row.birth_date_hebrew ||
      extraData['ת. לידה עברי'] || extraData['תאריך לידה עברי']),
    extra_data: extraData
  };
}

for (const student of db.prepare(`
  SELECT id_number, extra_data FROM students
  WHERE birth_date_hebrew IS NULL OR birth_date_hebrew = ''
`).all()) {
  const extraData = parseExtraData(student.extra_data);
  const hebrewBirthDate = normalizeHebrewBirthDate(
    extraData['ת. לידה עברי'] || extraData['תאריך לידה עברי']
  );
  if (hebrewBirthDate) {
    db.prepare('UPDATE students SET birth_date_hebrew = ? WHERE id_number = ?')
      .run(hebrewBirthDate, student.id_number);
  }
}

app.get('/api/students', (req, res) => {
  refreshWeddingStatuses();
  const { q } = req.query;
  // role מנוהל (custom, לא system) עם coordinator_track — רואה רק את המסלול שלה
  const sysRoles = ['admin', 'secretary', 'laborant'];
  const coordinatorTrack = !sysRoles.includes(req.user.role) && req.user.coordinator_track
    ? req.user.coordinator_track : null;

  if (q) {
    const query = String(q);
    const byName = nameSearchCondition('name', query);
    let rows = db.prepare(`SELECT * FROM students WHERE id_number LIKE ? OR ${byName.sql} ORDER BY name LIMIT 20`)
      .all(`%${query}%`, ...byName.params);
    if (coordinatorTrack) rows = rows.filter(s => (s.track || '').includes(coordinatorTrack));
    return res.json(rows.map(mapStudentRow));
  }
  let rows = db.prepare('SELECT * FROM students ORDER BY name').all();
  if (coordinatorTrack) rows = rows.filter(s => (s.track || '').includes(coordinatorTrack));
  res.json(rows.map(mapStudentRow));
});

// חיפוש גלובלי: תלמידות, ציוד, קודי מבחן, מורות, דפים, ארועים ומבחנים
app.get('/api/search', (req, res) => {
  const permissions = getUserPermissions(req.user.role);
  const q = String(req.query.q || '').trim();
  if (q.length < 2) return res.json({ students: [], equipment: [], examCodes: [], teachers: [], pages: [], calendarEvents: [], exams: [] });
  const like = `%${q}%`;
  const coordinatorTrack = !['admin','secretary','laborant'].includes(req.user.role) && req.user.coordinator_track
    ? req.user.coordinator_track : null;
  const students = permissions.students?.view
    ? (() => {
        const byName = nameSearchCondition('name', q);
        let rows = db.prepare(`SELECT id_number, name, track, year FROM students WHERE ${byName.sql} OR id_number LIKE ? ORDER BY name LIMIT 5`).all(...byName.params, like).map(mapStudentRow);
        if (coordinatorTrack) rows = rows.filter(s => (s.track || '').includes(coordinatorTrack));
        return rows;
      })()
    : [];
  const equipment = permissions.equipment?.view
    ? db.prepare('SELECT id, name, category, barcode FROM equipment WHERE name LIKE ? OR barcode LIKE ? LIMIT 5').all(like, like)
    : [];
  const examCodes = permissions.exams?.view && permissions.students?.view ? db.prepare(`
    SELECT c.code, e.name AS exam_name, s.name AS student_name
    FROM exam_codes c JOIN exams e ON e.id = c.exam_id JOIN students s ON s.id_number = c.id_number
    WHERE c.code LIKE ? LIMIT 5
  `).all(like) : [];
  const teachers = permissions.teachers?.view
    ? (() => {
        const byName = nameSearchCondition('name', q);
        return db.prepare(`SELECT * FROM teachers WHERE ${byName.sql} OR subject LIKE ? ORDER BY name LIMIT 5`).all(...byName.params, like);
      })()
    : [];
  // חיפוש בדפים אישיים — רק דפים שהמשתמשת רשאית לראות
  const pages = permissions.pages?.view ? db.prepare(`
    SELECT p.id, p.title, t.name AS topic_name
    FROM personal_pages p
    JOIN page_topics t ON t.id = p.topic_id
    WHERE (p.title LIKE ? OR p.body LIKE ?)
      AND (p.visibility = 'public' OR p.created_by = ? OR EXISTS (
        SELECT 1 FROM page_access_requests r
        WHERE r.page_id = p.id AND r.user_id = ? AND r.status = 'approved'
      ))
    LIMIT 5
  `).all(like, like, req.user.id, req.user.id) : [];
  // חיפוש ארועי לוח שנה
  const calendarEvents = permissions.calendar?.view ? db.prepare(`
    SELECT id, title, event_date, category, source_sheet
    FROM calendar_events
    WHERE title LIKE ? OR category LIKE ? OR notes LIKE ?
    ORDER BY event_date DESC LIMIT 5
  `).all(like, like, like) : [];
  // חיפוש מבחנים לפי שם
  const exams = permissions.exams?.view ? db.prepare(`
    SELECT id, name, exam_date, track
    FROM exams
    WHERE name LIKE ? OR track LIKE ?
    ORDER BY exam_date DESC LIMIT 5
  `).all(like, like) : [];
  res.json({ students, equipment, examCodes, teachers, pages, calendarEvents, exams });
});

// חיפוש מתקדם — עם פילטרים מורחבים
app.get('/api/search/advanced', (req, res) => {
  const permissions = getUserPermissions(req.user.role);
  const q = String(req.query.q || '').trim();
  const type = String(req.query.type || 'all'); // all | students | equipment | teachers | exams | events
  const dateFrom = String(req.query.date_from || '');
  const dateTo = String(req.query.date_to || '');
  const year = String(req.query.year || '');
  const track = String(req.query.track || '');
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = Math.min(50, Math.max(5, Number(req.query.per_page) || 20));
  const offset = (page - 1) * perPage;

  if (q.length < 1 && !dateFrom && !dateTo && !year && !track) {
    return res.json({ results: [], total: 0, page, per_page: perPage, type });
  }

  const like = q.length >= 1 ? `%${q}%` : null;
  const coordinatorTrack = !['admin','secretary','laborant'].includes(req.user.role) && req.user.coordinator_track
    ? req.user.coordinator_track : null;

  const results = [];

  // Students
  if ((type === 'all' || type === 'students') && permissions.students?.view) {
    const conditions = ['1=1'];
    const params = [];
    if (like) { conditions.push('(s.name LIKE ? OR s.id_number LIKE ? OR s.phone LIKE ?)'); params.push(like, like, like); }
    if (year) { conditions.push('s.year = ?'); params.push(year); }
    if (track) { conditions.push('s.track LIKE ?'); params.push(`%${track}%`); }
    if (coordinatorTrack) { conditions.push('s.track LIKE ?'); params.push(`%${coordinatorTrack}%`); }

    const rows = db.prepare(`
      SELECT 'student' AS result_type, s.id_number AS id, s.name, s.track, s.year,
        s.phone, s.birth_date, s.marital_status,
        NULL AS barcode, NULL AS category, NULL AS event_date, NULL AS subject
      FROM students s
      WHERE ${conditions.join(' AND ')}
      ORDER BY s.name COLLATE NOCASE
      LIMIT ? OFFSET ?
    `).all(...params, perPage, offset).map(mapStudentRow);
    results.push(...rows.map(r => ({ ...r, result_type: 'student' })));
  }

  // Equipment
  if ((type === 'all' || type === 'equipment') && permissions.equipment?.view) {
    const conditions = ['1=1'];
    const params = [];
    if (like) { conditions.push('(e.name LIKE ? OR e.barcode LIKE ? OR e.description LIKE ?)'); params.push(like, like, like); }
    if (track) { conditions.push('e.category LIKE ?'); params.push(`%${track}%`); }

    const rows = db.prepare(`
      SELECT 'equipment' AS result_type, e.id, e.name, e.category, e.subcategory,
        e.barcode, e.description,
        CASE WHEN l.id IS NOT NULL THEN 'borrowed' ELSE 'available' END AS status
      FROM equipment e
      LEFT JOIN loans l ON l.equipment_id = e.id AND l.actual_return IS NULL
      WHERE ${conditions.join(' AND ')}
      ORDER BY e.name COLLATE NOCASE
      LIMIT ? OFFSET ?
    `).all(...params, perPage, offset);
    results.push(...rows.map(r => ({ ...r, result_type: 'equipment' })));
  }

  // Teachers
  if ((type === 'all' || type === 'teachers') && permissions.teachers?.view) {
    const conditions = ['1=1'];
    const params = [];
    if (like) { conditions.push('(t.name LIKE ? OR t.subject LIKE ? OR t.specialization LIKE ? OR t.phone LIKE ?)'); params.push(like, like, like, like); }

    const rows = db.prepare(`
      SELECT 'teacher' AS result_type, t.id, t.name, t.subject, t.specialization, t.phone, t.email, t.active
      FROM teachers t
      WHERE ${conditions.join(' AND ')}
      ORDER BY t.name COLLATE NOCASE
      LIMIT ? OFFSET ?
    `).all(...params, perPage, offset);
    results.push(...rows.map(r => ({ ...r, result_type: 'teacher' })));
  }

  // Exams
  if ((type === 'all' || type === 'exams') && permissions.exams?.view) {
    const conditions = ['1=1'];
    const params = [];
    if (like) { conditions.push('(e.name LIKE ? OR e.track LIKE ?)'); params.push(like, like); }
    if (dateFrom) { conditions.push('e.exam_date >= ?'); params.push(dateFrom); }
    if (dateTo) { conditions.push('e.exam_date <= ?'); params.push(dateTo); }
    if (year) { conditions.push('e.year = ?'); params.push(year); }
    if (track) { conditions.push('e.track LIKE ?'); params.push(`%${track}%`); }

    const rows = db.prepare(`
      SELECT 'exam' AS result_type, e.*,
        COUNT(c.code) AS total_codes,
        COUNT(g.code) AS graded_count
      FROM exams e
      LEFT JOIN exam_codes c ON c.exam_id = e.id
      LEFT JOIN exam_grades g ON g.code = c.code
      WHERE ${conditions.join(' AND ')}
      GROUP BY e.id
      ORDER BY e.exam_date DESC
      LIMIT ? OFFSET ?
    `).all(...params, perPage, offset);
    results.push(...rows.map(r => ({ ...r, result_type: 'exam' })));
  }

  // Calendar Events
  if ((type === 'all' || type === 'events') && permissions.calendar?.view) {
    const conditions = ['1=1'];
    const params = [];
    if (like) { conditions.push('(ce.title LIKE ? OR ce.category LIKE ? OR ce.notes LIKE ?)'); params.push(like, like, like); }
    if (dateFrom) { conditions.push('ce.event_date >= ?'); params.push(dateFrom); }
    if (dateTo) { conditions.push('ce.event_date <= ?'); params.push(dateTo); }

    const rows = db.prepare(`
      SELECT 'event' AS result_type, ce.id, ce.title, ce.event_date, ce.category, ce.notes
      FROM calendar_events ce
      WHERE ${conditions.join(' AND ')}
      ORDER BY ce.event_date DESC
      LIMIT ? OFFSET ?
    `).all(...params, perPage, offset);
    results.push(...rows.map(r => ({ ...r, result_type: 'event' })));
  }

  res.json({
    results,
    total: results.length,
    page,
    per_page: perPage,
    type,
    query: { q, type, date_from: dateFrom, date_to: dateTo, year, track }
  });
});

// סיכום דרישות לכל התלמידות בקריאה אחת — לטבלת Excel
app.get('/api/students/requirements-summary', (req, res) => {
  const rows = db.prepare(`
    SELECT
      s.id_number,
      COUNT(tr.id) AS total_reqs,
      COUNT(sr.requirement_id) AS completed_reqs,
      SUM(CASE WHEN tr.required = 1 AND sr.requirement_id IS NULL
               AND (tr.years IS NULL OR tr.years LIKE '%' || s.year || '%')
               THEN 1 ELSE 0 END) AS missing_required
    FROM students s
    LEFT JOIN tracks t ON (s.track LIKE '%' || t.name || '%')
    LEFT JOIN track_requirements tr ON tr.track_id = t.id
      AND (tr.years IS NULL OR tr.years LIKE '%' || s.year || '%')
    LEFT JOIN student_requirements sr ON sr.id_number = s.id_number AND sr.requirement_id = tr.id
    GROUP BY s.id_number
  `).all();
  const map = {};
  for (const r of rows) {
    map[r.id_number] = { total: r.total_reqs, completed: r.completed_reqs, missing: r.missing_required };
  }
  res.json(map);
});

app.get('/api/students/missing-requirements', (req, res) => {
  const permissions = getUserPermissions(req.user.role);
  if (!permissions.tracks?.view) return res.status(403).json({ error: 'אין לך הרשאת צפייה בדרישות המסלולים' });
  const rows = db.prepare(`
    SELECT s.id_number, s.name, s.track, s.year, COUNT(DISTINCT tr.id) AS missing_required
    FROM students s
    JOIN tracks t ON s.track LIKE '%' || t.name || '%'
    JOIN track_requirements tr ON tr.track_id = t.id AND tr.required = 1
      AND (tr.years IS NULL OR tr.years LIKE '%' || s.year || '%')
    LEFT JOIN student_requirements sr
      ON sr.id_number = s.id_number AND sr.requirement_id = tr.id
    WHERE sr.requirement_id IS NULL
    GROUP BY s.id_number
    HAVING missing_required > 0
    ORDER BY missing_required DESC, s.name COLLATE NOCASE
    LIMIT 30
  `).all();
  res.json(rows);
});

// רשימת כיתות (מקבילות) ייחודיות — חייב להיות לפני /:id_number
app.post('/api/students/promote-year', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (req.body?.confirmation !== 'אני מאשרת לעלות שנה') {
    return res.status(400).json({ error: 'יש להקליד בדיוק: אני מאשרת לעלות שנה' });
  }
  const result = promoteStudentYears(db);
  res.json({ success: true, ...result, can_undo: canUndoStudentYearPromotion(db) });
});

app.get('/api/students/promotion-status', (_req, res) => {
  res.json({ can_undo: canUndoStudentYearPromotion(db) });
});

app.post('/api/students/undo-promotion', (_req, res) => {
  if (_req.user.role !== 'admin' && _req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const result = undoStudentYearPromotion(db);
  if (!result.undone) return res.status(409).json({ error: 'אין העלאת שנה אחרונה שניתן לבטל' });
  res.json({ success: true, ...result });
});

// יצירת תלמידה חדשה ידנית
app.post('/api/students', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const id_number = String(req.body?.id_number || '').trim();
  const name      = String(req.body?.name      || '').trim();
  const phone     = String(req.body?.phone     || '').trim() || null;
  const track     = String(req.body?.track     || '').trim() || null;
  const year      = String(req.body?.year      || '').trim() || null;
  const parallel  = year === 'ג' ? null : (String(req.body?.parallel || '').trim() || null);
  const address   = String(req.body?.address   || '').trim() || null;
  const birth_date= String(req.body?.birth_date|| '').trim() || null;
  const birth_date_hebrew = normalizeHebrewBirthDate(req.body?.birth_date_hebrew);
  if (req.body?.birth_date_hebrew && !birth_date_hebrew) {
    return res.status(400).json({ error: 'יש להזין תאריך לידה עברי תקין, למשל כ״ג שבט' });
  }
  if (!id_number) return res.status(400).json({ error: 'מספר תעודת זהות הוא שדה חובה' });
  if (!name)      return res.status(400).json({ error: 'שם התלמידה הוא שדה חובה' });
  if (!/^\d{7,9}$/.test(id_number)) return res.status(400).json({ error: 'מספר תעודת זהות צריך להכיל 7–9 ספרות' });
  const existing = db.prepare('SELECT id_number FROM students WHERE id_number = ?').get(id_number);
  if (existing) return res.status(409).json({ error: 'תלמידה עם מספר תעודת זהות זה כבר קיימת במערכת' });
  const className = buildStudentClassName(year, parallel);
  db.prepare(`
    INSERT INTO students (id_number, name, phone, track, year, parallel, class_name, address, birth_date, birth_date_hebrew, extra_data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}')
  `).run(id_number, name, phone, track, year, parallel, className, address, birth_date, birth_date_hebrew);
  logActivity(req.user.id, 'נרשמה תלמידה חדשה', 'student', id_number, 'נוספה למערכת');
  // צור רשומת הדפסה צבעונית אוטומטית (0/20)
  if (name && name.trim()) {
    const nameParts = name.trim().split(/\s+/);
    const cpFamily  = nameParts.length > 1 ? nameParts[nameParts.length - 1] : name.trim();
    const cpFirst   = nameParts.length > 1 ? nameParts.slice(0, -1).join(' ') : name.trim();
    const cpYear    = year || 'ללא שנה';
    const cpTrack   = track || 'ללא מסלול';
    db.prepare(`INSERT OR IGNORE INTO color_prints (student_name, family_name, track, year_group, quota, used, updated_at) VALUES (?, ?, ?, ?, 20, 0, datetime('now'))`).run(cpFirst, cpFamily, cpTrack, cpYear);
  }
  res.status(201).json({ id_number, name });
});

app.get('/api/students/classes', (req, res) => {  const rows = db.prepare(`
    SELECT year, parallel, COUNT(*) as count
    FROM students
    WHERE year IS NOT NULL AND year != ''
      AND year != 'בוגרות'
      AND parallel IS NOT NULL AND parallel != '' AND parallel != '0'
    GROUP BY year, parallel
    ORDER BY year, parallel
  `).all();
  const list = rows.map(r => ({
    parallel: `${r.year}_${r.parallel}`,
    label: `כיתה ${buildStudentClassName(r.year, r.parallel)}`,
    class_name: r.year,
    parallel_num: r.parallel,
    count: r.count
  }));
  res.json(list);
});

app.get('/api/students/:id_number', (req, res) => {
  refreshWeddingStatuses();
  const student = db.prepare('SELECT * FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'לא נמצא' });
  const loans = db.prepare(`
    SELECT l.*, e.name as equipment_name, e.barcode, e.category
    FROM loans l JOIN equipment e ON e.id = l.equipment_id
    WHERE l.borrower_id_number = ?
    ORDER BY l.loan_date DESC
  `).all(req.params.id_number);
  res.json({ ...mapStudentRow(student), loans });
});

app.post('/api/students/:id_number/wedding', (req, res) => {
  const student = db.prepare('SELECT * FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  if (!['admin', 'secretary', 'laborant'].includes(req.user.role) && req.user.coordinator_track &&
      !String(student.track || '').includes(req.user.coordinator_track)) {
    return res.status(403).json({ error: 'אין הרשאה לעדכן תלמידה זו' });
  }
  try {
    registerWedding(db, student, req.body?.date, req.body?.venue, todayInIsrael(), req.user?.id || null);
    res.json({ success: true });
  } catch (error) {
    if (error instanceof Error && !error.code) return res.status(400).json({ error: error.message });
    console.error('Wedding registration failed:', error);
    res.status(500).json({ error: 'שמירת החתונה נכשלה' });
  }
});

app.put('/api/students/:id_number', (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'שם התלמידה הוא שדה חובה' });
  const existing = db.prepare('SELECT * FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!existing) return res.status(404).json({ error: 'לא נמצאה תלמידה עם מספר זהות זה' });

  const optionalText = (value, currentValue) => {
    if (value === undefined) return currentValue ?? null;
    const text = String(value || '').trim();
    return text || null;
  };

  const sanitizeExtraData = (value, currentValue) => {
    if (value === undefined) return parseExtraData(currentValue);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const clean = {};
    for (const [key, raw] of Object.entries(value)) {
      const cleanKey = String(key || '').trim();
      const cleanValue = String(raw || '').trim();
      if (!cleanKey || !cleanValue) continue;
      clean[cleanKey] = cleanValue;
    }
    return clean;
  };

  const phone = optionalText(req.body?.phone, existing.phone);
  const address = optionalText(req.body?.address, existing.address);
  const track = optionalText(req.body?.track, existing.track);
  const year = optionalText(req.body?.year, existing.year);
  const phoneCode = optionalText(req.body?.phone_code, existing.phone_code);
  const birthDateInput = req.body?.birth_date;
  const birthDate = birthDateInput !== undefined
    ? normalizeBirthDate(birthDateInput)
    : (existing.birth_date ?? null);
  if (birthDateInput !== undefined && String(birthDateInput || '').trim() && !birthDate) {
    return res.status(400).json({ error: 'יש להזין תאריך לידה תקין' });
  }
  const birthDateHebrewInput = req.body?.birth_date_hebrew;
  const birthDateHebrew = birthDateHebrewInput !== undefined
    ? normalizeHebrewBirthDate(birthDateHebrewInput)
    : normalizeHebrewBirthDate(existing.birth_date_hebrew ||
      parseExtraData(existing.extra_data)['ת. לידה עברי'] ||
      parseExtraData(existing.extra_data)['תאריך לידה עברי']);
  if (birthDateHebrewInput !== undefined && String(birthDateHebrewInput || '').trim() && !birthDateHebrew) {
    return res.status(400).json({ error: 'יש להזין תאריך לידה עברי תקין, למשל כ״ג שבט' });
  }
  const parallel = year === 'ג' ? null : optionalText(req.body?.parallel, existing.parallel);
  const extraData = sanitizeExtraData(req.body?.extra_data, existing.extra_data);
  const className = buildStudentClassName(year, parallel);
  const maritalStatus = optionalText(req.body?.marital_status, existing.marital_status);
  const marriedName   = optionalText(req.body?.married_name,   existing.married_name);
  const personalPhone = optionalText(req.body?.personal_phone, existing.personal_phone);
  const graduateAddress = optionalText(req.body?.graduate_address, existing.graduate_address);
  const weddingDate   = req.body?.wedding_date !== undefined
    ? (String(req.body.wedding_date || '').trim() || null)
    : (existing.wedding_date ?? null);
  const weddingVenue  = optionalText(req.body?.wedding_venue, existing.wedding_venue);
  let engagementDate = req.body?.engagement_date !== undefined
    ? (String(req.body.engagement_date || '').trim() || null)
    : (existing.engagement_date ?? null);
  if (engagementDate && !validDate(engagementDate)) {
    return res.status(400).json({ error: 'יש להזין תאריך אירוסין תקין' });
  }
  // התארסה עכשיו ולא הוזן תאריך — תאריך האירוסין הוא היום
  if (maritalStatus === 'מאורסת' && existing.marital_status !== 'מאורסת' && !engagementDate) {
    engagementDate = todayInIsrael();
  }
  if (maritalStatus !== 'מאורסת' && maritalStatus !== 'נשואה') engagementDate = null;

  const updateNotice = buildStudentUpdateNotice(existing, {
    name, address, phone, phone_code: phoneCode, track, year, parallel,
    marital_status: maritalStatus, married_name: marriedName, personal_phone: personalPhone,
    wedding_date: weddingDate, wedding_venue: weddingVenue, extra_data: extraData
  });
  db.transaction(() => {
    db.prepare(`
    UPDATE students SET name = ?, phone = ?, phone_code = ?, track = ?, year = ?, parallel = ?, class_name = ?, extra_data = ?,
      address = ?, birth_date = ?, birth_date_hebrew = ?, marital_status = ?, married_name = ?, personal_phone = ?, graduate_address = ?, wedding_date = ?, wedding_venue = ?,
      engagement_date = ?
    WHERE id_number = ?
    `).run(name, phone, phoneCode, track, year, parallel, className, JSON.stringify(extraData), address,
      birthDate, birthDateHebrew, maritalStatus, marriedName, personalPhone, graduateAddress, weddingDate, weddingVenue,
      engagementDate, req.params.id_number);
    if (maritalStatus !== existing.marital_status || weddingDate !== existing.wedding_date) {
      db.prepare('DELETE FROM scheduled_wedding_status WHERE id_number = ?').run(req.params.id_number);
    }
    if (updateNotice) {
      db.prepare(`
        INSERT INTO student_notices (id_number, title, body, notice_date, visibility, created_by)
        VALUES (?, ?, ?, ?, 'staff', ?)
      `).run(req.params.id_number, updateNotice.title, updateNotice.body, todayInIsrael(), req.user?.id || null);
    }
  })();
  logActivity(req.user.id, 'עודכנו פרטי תלמידה', 'student', req.params.id_number, 'פרטים אישיים עודכנו');
  res.json({ success: true, notice_created: Boolean(updateNotice) });
});

// העלאת תמונת פרופיל לתלמידה
app.post('/api/students/:id_number/photo', upload.single('image'), (req, res) => {
  const student = db.prepare('SELECT id_number FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) {
    if (req.file) fs.rmSync(req.file.path, { force: true });
    return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  }
  if (!req.file) return res.status(400).json({ error: 'לא נבחר קובץ' });
  const photoUrl = `/uploads/${req.file.filename}`;
  if (!saveStudentPhoto(db, req.params.id_number, photoUrl)) {
    fs.rmSync(req.file.path, { force: true });
    return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  }
  registerUploadedFile(req.file, 'students');
  res.json({ url: photoUrl });
});

// עדכון/הסרת תמונת פרופיל
app.patch('/api/students/:id_number/photo', (req, res) => {
  const result = clearStudentPhoto(db, req.params.id_number);
  if (!result) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  if (result.photoUrl?.startsWith('/uploads/')) {
    const filename = path.basename(result.photoUrl);
    fs.rmSync(path.join(uploadsDir, filename), { force: true });
    db.prepare('DELETE FROM uploaded_file_permissions WHERE filename = ?').run(filename);
  }
  res.json({ success: true });
});

app.get('/api/students/:id_number/details', (req, res) => {
  const student = db.prepare('SELECT * FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'לא נמצא' });
  res.json(mapStudentRow(student));
});

// ?? תיק סרוק (מסמכים) ??????????????????????????????????????
app.get('/api/students/:id_number/documents', (req, res) => {
  const docs = db.prepare(`
    SELECT d.id, d.file_name, d.file_url, d.created_at, u.name AS uploaded_by_name
    FROM student_documents d LEFT JOIN users u ON u.id = d.uploaded_by
    WHERE d.id_number = ? ORDER BY d.created_at DESC
  `).all(req.params.id_number);
  res.json(docs);
});

app.post('/api/students/:id_number/documents', xlsxUpload.single('file'), (req, res) => {
  const student = db.prepare('SELECT id_number FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  if (!req.file) return res.status(400).json({ error: 'לא נבחר קובץ' });
  const ALLOWED = ['application/pdf','image/jpeg','image/png','image/webp','image/gif',
    'application/msword','application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
  if (!ALLOWED.includes(req.file.mimetype)) return res.status(400).json({ error: 'סוג קובץ לא מורשה' });
  // תיקון encoding של שם הקובץ (multer מקבל Latin-1, שם עברי צריך UTF-8)
  const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
  const ext = require('path').extname(originalName) || '';
  const fname = `${Date.now()}-doc${ext}`;
  require('fs').writeFileSync(require('path').join(uploadsDir, fname), req.file.buffer);
  const fileUrl = `/uploads/${fname}`;
  const result = db.prepare(`
    INSERT INTO student_documents (id_number, file_name, file_url, uploaded_by) VALUES (?, ?, ?, ?)
  `).run(req.params.id_number, originalName, fileUrl, req.user.id);
  res.status(201).json({ id: result.lastInsertRowid, file_name: req.file.originalname, file_url: fileUrl });
});

app.delete('/api/students/:id_number/documents/:doc_id', (req, res) => {
  if (!getUserPermissions(req.user.role).students?.delete) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בתלמידות' });
  }
  const document = db.prepare('SELECT id FROM student_documents WHERE id = ? AND id_number = ?')
    .get(Number(req.params.doc_id), req.params.id_number);
  if (!document) return res.status(404).json({ error: 'המסמך לא נמצא' });
  db.prepare('DELETE FROM student_documents WHERE id = ? AND id_number = ?')
    .run(Number(req.params.doc_id), req.params.id_number);
  res.json({ success: true });
});

// ?? לוח מודעות ??????????????????????????????????????????????
app.get('/api/students/:id_number/notices', (req, res) => {
  const notices = db.prepare(`
    SELECT n.id, n.title, n.body, n.notice_date, n.visibility, n.created_at, u.name AS created_by_name
    FROM student_notices n LEFT JOIN users u ON u.id = n.created_by
    WHERE n.id_number = ? ORDER BY n.notice_date DESC, n.id DESC
  `).all(req.params.id_number);
  res.json(notices);
});

app.post('/api/students/:id_number/notices', (req, res) => {
  if (!getUserPermissions(req.user.role).students?.create) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בתלמידות' });
  }
  const title = String(req.body?.title || '').trim();
  const body  = String(req.body?.body  || '').trim();
  const notice_date = req.body?.notice_date;
  const visibility  = String(req.body?.visibility || 'staff');
  if (!title) return res.status(400).json({ error: 'כותרת חסרה' });
  if (!body)  return res.status(400).json({ error: 'תוכן חסר' });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(notice_date || '')) return res.status(400).json({ error: 'תאריך לא תקין' });
  if (!['staff','student','all'].includes(visibility)) return res.status(400).json({ error: 'נראות לא תקינה' });
  const result = db.prepare(`
    INSERT INTO student_notices (id_number, title, body, notice_date, visibility, created_by)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(req.params.id_number, title, body, notice_date, visibility, req.user.id);
  logActivity(req.user.id, 'נוספה מודעה לתלמידה', 'student', req.params.id_number, title);
  res.status(201).json({ id: result.lastInsertRowid });
});

app.delete('/api/students/:id_number/notices/:notice_id', (req, res) => {
  if (!getUserPermissions(req.user.role).students?.delete) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בתלמידות' });
  }
  const notice = db.prepare('SELECT title FROM student_notices WHERE id = ? AND id_number = ?')
    .get(Number(req.params.notice_id), req.params.id_number);
  if (!notice) return res.status(404).json({ error: 'המודעה לא נמצאה' });
  db.prepare('DELETE FROM student_notices WHERE id = ? AND id_number = ?')
    .run(Number(req.params.notice_id), req.params.id_number);
  logActivity(req.user.id, 'נמחקה מודעה מתלמידה', 'student', req.params.id_number, notice.title);
  res.json({ success: true });
});

app.delete('/api/students/:id_number', (req, res) => {
  if (!getUserPermissions(req.user.role).students?.delete) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בתלמידות' });
  }
  const idNumber = String(req.params.id_number || '').trim();
  const student = db.prepare('SELECT id_number, name FROM students WHERE id_number = ?').get(idNumber);
  if (!student) return res.status(404).json({ error: 'לא נמצאה תלמידה עם מספר זהות זה' });

  const activeLoan = db.prepare(`
    SELECT id FROM loans
    WHERE borrower_id_number = ? AND actual_return IS NULL
    LIMIT 1
  `).get(idNumber);
  if (activeLoan) {
    return res.status(400).json({ error: 'לא ניתן למחוק תלמידה עם השאלות פעילות' });
  }

  const removeStudent = db.transaction(() => {
    const files = db.prepare('SELECT file_stored FROM student_requirements WHERE id_number = ?').all(idNumber);
    removeStoredFiles(files);
    db.prepare('DELETE FROM student_requirements WHERE id_number = ?').run(idNumber);
    db.prepare('DELETE FROM students WHERE id_number = ?').run(idNumber);
  });

  removeStudent();
  res.json({ success: true, id_number: student.id_number, name: student.name });
});

app.post('/api/admin/reset-database', (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'מנהלת מערכת בלבד' });
  if (req.body?.confirmation !== 'מחיקת כל התלמידות') {
    return res.status(400).json({ error: 'יש לאשר במפורש את המחיקה' });
  }
  const permissions = getUserPermissions(req.user.role);
  if (['students', 'tracks', 'exams'].some(feature => !permissions[feature]?.delete)) {
    return res.status(403).json({ error: 'נדרשת הרשאת שינוי בכל התחומים שיימחקו' });
  }
  const count = (table) => db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get().c;
  const before = {
    students: count('students'),
    student_requirements: count('student_requirements'),
    tracks: count('tracks'),
    track_requirements: count('track_requirements'),
    exams: count('exams'),
    exam_codes: count('exam_codes'),
    exam_grades: count('exam_grades')
  };

  const resetTx = db.transaction(() => {
    const files = db.prepare('SELECT file_stored FROM student_requirements WHERE file_stored IS NOT NULL').all();
    removeStoredFiles(files);

    db.prepare('DELETE FROM student_requirements').run();
    db.prepare('DELETE FROM students').run();
    db.prepare('DELETE FROM track_requirements').run();
    db.prepare('DELETE FROM tracks').run();
    db.prepare('DELETE FROM exam_grades').run();
    db.prepare('DELETE FROM exam_codes').run();
    db.prepare('DELETE FROM exams').run();
    db.prepare("DELETE FROM sqlite_sequence WHERE name IN ('students','tracks','track_requirements','exams')").run();
  });

  resetTx();
  logActivity(req.user.id, 'איפוס מסד נתונים', 'system', 'reset-database',
    `students=${before.students}, tracks=${before.tracks}, exams=${before.exams}`);
  res.json({
    success: true,
    message: 'נתוני התלמידות והמסלולים אופסו בהצלחה',
    cleared: before
  });
});

// ?? Tracks and requirements ????????????????????????????????
db.exec(`
  CREATE TABLE IF NOT EXISTS tracks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL
  );
  CREATE TABLE IF NOT EXISTS track_requirements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    track_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    required INTEGER NOT NULL DEFAULT 1,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS student_requirements (
    id_number TEXT NOT NULL,
    requirement_id INTEGER NOT NULL,
    completed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_by TEXT,
    PRIMARY KEY (id_number, requirement_id)
  );
`);
for (const [table, column, ddl] of [
  ['track_requirements', 'requires_file', 'INTEGER NOT NULL DEFAULT 0'],
  ['student_requirements', 'file_stored', 'TEXT'],
  ['student_requirements', 'file_name', 'TEXT'],
  ['student_requirements', 'file_mime', 'TEXT'],
  ['tracks', 'merged_into', 'INTEGER'],
  ['track_requirements', 'years', 'TEXT']
]) {
  if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
  }
}

function removeStoredFiles(rows) {
  for (const row of rows) {
    if (row.file_stored) fs.rm(path.join(requirementFilesDir, path.basename(row.file_stored)), { force: true }, () => {});
  }
}

// Student tracks come from free-text Excel cells, so extra spaces must not break matching
function normalizeTrackName(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

// years: null means every year; otherwise a comma list such as "ה" or "ה,ו"
const REQUIREMENT_YEARS = ['ה', 'ו'];
function normalizeYears(value) {
  const list = Array.isArray(value) ? value : [];
  const picked = REQUIREMENT_YEARS.filter((y) => list.includes(y));
  return picked.length && picked.length < REQUIREMENT_YEARS.length ? picked.join(',') : null;
}

function requirementAppliesTo(requirement, student) {
  if (!requirement.years) return true;
  return requirement.years.split(',').includes(normalizeTrackName(student.year));
}

function findStudentTrackIds(student) {
  if (!student?.track) return [];
  const tracks = db.prepare('SELECT id, name, merged_into FROM tracks').all();
  return resolveStudentTrackIds(student.track, tracks);
}

function validTrackName(value) {
  const name = normalizeTrackName(value);
  if (!name) return { error: 'שם המסלול הוא שדה חובה' };
  if (name.length > 100) return { error: 'שם המסלול ארוך מדי' };
  return { name };
}

function validRequirement(body) {
  const title = String(body?.title || '').replace(/\s+/g, ' ').trim();
  if (!title) return { error: 'שם הדרישה הוא שדה חובה' };
  if (title.length > 200) return { error: 'שם הדרישה ארוך מדי' };
  return { title, required: body?.required === false || body?.required === 0 ? 0 : 1,
    requires_file: body?.requires_file === true || body?.requires_file === 1 ? 1 : 0,
    years: normalizeYears(body?.years) };
}

app.get('/api/tracks', (req, res) => {
  const tracks = db.prepare('SELECT * FROM tracks ORDER BY name').all();
  const requirements = db.prepare('SELECT * FROM track_requirements ORDER BY sort_order, id').all();
  const counts = new Map();
  const rows = db.prepare("SELECT track, COUNT(*) AS n FROM students WHERE track IS NOT NULL GROUP BY track").all();
  for (const row of rows) {
    const names = splitTrackValues(row.track);
    for (const name of names) {
      if (name) counts.set(name, (counts.get(name) || 0) + row.n);
    }
  }
  const defined = new Set(tracks.map((t) => t.name));
  const trackById = new Map(tracks.map((t) => [t.id, t]));
  const ownCount = (t) => counts.get(t.name) || 0;
  res.json({
    tracks: tracks.map((t) => ({
      ...t,
      merged_into_name: t.merged_into ? trackById.get(t.merged_into)?.name || null : null,
      own_student_count: ownCount(t),
      student_count: ownCount(t) + tracks.filter((m) => m.merged_into === t.id).reduce((sum, m) => sum + ownCount(m), 0),
      merged_from: tracks.filter((m) => m.merged_into === t.id).map((m) => ({ id: m.id, name: m.name })),
      requirements: requirements.filter((r) => r.track_id === t.id),
    })),
    undefined_tracks: [...counts]
      .filter(([name]) => !defined.has(name))
      .map(([name, student_count]) => ({ name, student_count }))
      .sort((a, b) => a.name.localeCompare(b.name, 'he')),
  });
});

app.post('/api/tracks', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const checked = validTrackName(req.body?.name);
  if (checked.error) return res.status(400).json({ error: checked.error });
  if (db.prepare('SELECT 1 FROM tracks WHERE name = ?').get(checked.name)) {
    return res.status(409).json({ error: 'מסלול בשם הזה כבר קיים' });
  }
  const result = db.prepare('INSERT INTO tracks (name) VALUES (?)').run(checked.name);
  res.status(201).json({ id: Number(result.lastInsertRowid), name: checked.name });
});

app.put('/api/tracks/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const checked = validTrackName(req.body?.name);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(req.params.id);
  if (!track) return res.status(404).json({ error: 'המסלול לא נמצא' });
  if (db.prepare('SELECT 1 FROM tracks WHERE name = ? AND id != ?').get(checked.name, track.id)) {
    return res.status(409).json({ error: 'מסלול בשם הזה כבר קיים' });
  }
  db.transaction(() => {
    db.prepare('UPDATE tracks SET name = ? WHERE id = ?').run(checked.name, track.id);
    // Keep students attached to the track after a rename
    const updateStudents = db.prepare('UPDATE students SET track = ? WHERE track = ?');
    for (const { track: raw } of db.prepare('SELECT DISTINCT track FROM students WHERE track IS NOT NULL').all()) {
      if (normalizeTrackName(raw) === track.name) updateStudents.run(checked.name, raw);
    }
  })();
  res.json({ success: true });
});

app.put('/api/tracks/:id/merge', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(req.params.id);
  if (!track) return res.status(404).json({ error: 'המסלול לא נמצא' });
  const targetId = req.body?.target_id;
  if (targetId === null) {
    db.prepare('UPDATE tracks SET merged_into = NULL WHERE id = ?').run(track.id);
    return res.json({ success: true });
  }
  if (!Number.isInteger(targetId)) return res.status(400).json({ error: 'יש לבחור מסלול' });
  if (targetId === track.id) return res.status(400).json({ error: 'אי אפשר לאחד מסלול עם עצמו' });
  const target = db.prepare('SELECT * FROM tracks WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'מסלול היעד לא נמצא' });
  if (target.merged_into) return res.status(400).json({ error: `המסלול "${target.name}" עצמו מאוחד למסלול אחר. יש לבחור את המסלול הראשי.` });
  if (db.prepare('SELECT 1 FROM tracks WHERE merged_into = ?').get(track.id)) {
    return res.status(400).json({ error: 'מסלולים אחרים מאוחדים למסלול הזה. יש להפריד אותם קודם.' });
  }
  db.prepare('UPDATE tracks SET merged_into = ? WHERE id = ?').run(target.id, track.id);
  res.json({ success: true });
});

app.delete('/api/tracks/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(req.params.id);
  if (!track) return res.status(404).json({ error: 'המסלול לא נמצא' });
  db.transaction(() => {
    db.prepare('UPDATE tracks SET merged_into = NULL WHERE merged_into = ?').run(track.id);
    removeStoredFiles(db.prepare('SELECT file_stored FROM student_requirements WHERE requirement_id IN (SELECT id FROM track_requirements WHERE track_id = ?)').all(track.id));
    db.prepare('DELETE FROM student_requirements WHERE requirement_id IN (SELECT id FROM track_requirements WHERE track_id = ?)').run(track.id);
    db.prepare('DELETE FROM track_requirements WHERE track_id = ?').run(track.id);
    db.prepare('DELETE FROM tracks WHERE id = ?').run(track.id);
  })();
  res.json({ success: true });
});

app.post('/api/tracks/:id/requirements', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(req.params.id);
  if (!track) return res.status(404).json({ error: 'המסלול לא נמצא' });
  const checked = validRequirement(req.body);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const next = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM track_requirements WHERE track_id = ?').get(track.id).n;
  const result = db.prepare('INSERT INTO track_requirements (track_id, title, required, requires_file, years, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
    .run(track.id, checked.title, checked.required, checked.requires_file, checked.years, next);
  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

app.post('/api/track-requirements/bulk', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const checked = validRequirement(req.body);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const ids = Array.isArray(req.body?.track_ids) ? [...new Set(req.body.track_ids.map(Number))] : [];
  if (!ids.length || ids.length > 200 || ids.some((id) => !Number.isInteger(id))) {
    return res.status(400).json({ error: 'יש לבחור לפחות מסלול אחד' });
  }
  const tracks = ids.map((id) => db.prepare('SELECT id FROM tracks WHERE id = ?').get(id));
  if (tracks.some((t) => !t)) return res.status(404).json({ error: 'אחד המסלולים לא נמצא' });

  let added = 0;
  let skipped = 0;
  db.transaction(() => {
    for (const { id } of tracks) {
      if (db.prepare('SELECT 1 FROM track_requirements WHERE track_id = ? AND title = ?').get(id, checked.title)) {
        skipped++;
        continue;
      }
      const next = db.prepare('SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM track_requirements WHERE track_id = ?').get(id).n;
      db.prepare('INSERT INTO track_requirements (track_id, title, required, requires_file, years, sort_order) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, checked.title, checked.required, checked.requires_file, checked.years, next);
      added++;
    }
  })();
  res.status(201).json({ added, skipped });
});

app.put('/api/track-requirements/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const checked = validRequirement(req.body);
  if (checked.error) return res.status(400).json({ error: checked.error });
  const result = db.prepare('UPDATE track_requirements SET title = ?, required = ?, requires_file = ?, years = ? WHERE id = ?')
    .run(checked.title, checked.required, checked.requires_file, checked.years, req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'הדרישה לא נמצאה' });
  res.json({ success: true });
});

app.delete('/api/track-requirements/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const found = db.prepare('SELECT id FROM track_requirements WHERE id = ?').get(req.params.id);
  if (!found) return res.status(404).json({ error: 'הדרישה לא נמצאה' });
  db.transaction(() => {
    removeStoredFiles(db.prepare('SELECT file_stored FROM student_requirements WHERE requirement_id = ?').all(found.id));
    db.prepare('DELETE FROM student_requirements WHERE requirement_id = ?').run(found.id);
    db.prepare('DELETE FROM track_requirements WHERE id = ?').run(found.id);
  })();
  res.json({ success: true });
});

app.get('/api/students/:id_number/requirements', (req, res) => {
  const student = db.prepare('SELECT * FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'לא נמצא' });
  const trackNames = splitTrackValues(student.track);
  const trackIds = findStudentTrackIds(student);
  if (!trackIds.length) return res.json({ track: trackNames.join(' / ') || null, defined: false, requirements: [] });
  const placeholders = trackIds.map(() => '?').join(', ');
  const requirements = db.prepare(`
    SELECT r.id, r.title, r.required, r.requires_file, r.years, sr.completed_at, sr.completed_by, sr.file_name
    FROM track_requirements r
    LEFT JOIN student_requirements sr ON sr.requirement_id = r.id AND sr.id_number = ?
    WHERE r.track_id IN (${placeholders})
    ORDER BY r.sort_order, r.id
  `).all(student.id_number, ...trackIds).filter((r) => requirementAppliesTo(r, student));
  res.json({ track: trackNames.join(' / '), defined: true, requirements });
});

app.put('/api/students/:id_number/requirements/:requirement_id', (req, res) => {
  if (typeof req.body?.completed !== 'boolean') return res.status(400).json({ error: 'ערך לא תקין' });
  const student = db.prepare('SELECT * FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'לא נמצאה תלמידה עם מספר זהות זה' });
  const trackIds = findStudentTrackIds(student);
  const requirement = trackIds.length && db.prepare(`SELECT * FROM track_requirements WHERE id = ? AND track_id IN (${trackIds.map(() => '?').join(', ')})`)
    .get(req.params.requirement_id, ...trackIds);
  if (!requirement || !requirementAppliesTo(requirement, student)) {
    return res.status(404).json({ error: 'הדרישה אינה שייכת למסלול של התלמידה' });
  }
  if (req.body.completed) {
    if (requirement.requires_file) return res.status(400).json({ error: 'דרישה זו מסתיימת בהעלאת קובץ' });
    db.prepare('INSERT OR REPLACE INTO student_requirements (id_number, requirement_id, completed_by) VALUES (?, ?, ?)')
      .run(student.id_number, requirement.id, req.user.name);
  } else {
    removeStoredFiles(db.prepare('SELECT file_stored FROM student_requirements WHERE id_number = ? AND requirement_id = ?')
      .all(student.id_number, requirement.id));
    db.prepare('DELETE FROM student_requirements WHERE id_number = ? AND requirement_id = ?')
      .run(student.id_number, requirement.id);
  }
  logActivity(req.user.id, req.body.completed ? 'הושלמה דרישה לתלמידה' : 'בוטלה השלמת דרישה לתלמידה',
    'student', student.id_number, requirement.title);
  res.json({ success: true });
});

function findStudentFileRequirement(idNumber, requirementId) {
  const student = db.prepare('SELECT * FROM students WHERE id_number = ?').get(idNumber);
  const trackIds = student ? findStudentTrackIds(student) : [];
  const requirement = trackIds.length && db.prepare(`SELECT * FROM track_requirements WHERE id = ? AND track_id IN (${trackIds.map(() => '?').join(', ')})`)
    .get(requirementId, ...trackIds);
  return student && requirement && requirementAppliesTo(requirement, student) ? { student, requirement } : null;
}

app.post('/api/students/:id_number/requirements/:requirement_id/file', (req, res) => {
  requirementUpload.single('file')(req, res, (err) => {
    const discard = () => req.file && fs.rm(req.file.path, { force: true }, () => {});
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'הקובץ גדול מדי (עד 10MB)' : 'שגיאה בהעלאת הקובץ' });
    if (!req.file) return res.status(400).json({ error: 'יש לבחור קובץ PDF או תמונה' });
    const found = findStudentFileRequirement(req.params.id_number, req.params.requirement_id);
    if (!found || !found.requirement.requires_file) {
      discard();
      return res.status(404).json({ error: 'הדרישה אינה דורשת קובץ או אינה שייכת לתלמידה' });
    }
    const old = db.prepare('SELECT file_stored FROM student_requirements WHERE id_number = ? AND requirement_id = ?')
      .all(found.student.id_number, found.requirement.id);
    const originalName = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 200);
    db.prepare(`INSERT OR REPLACE INTO student_requirements
      (id_number, requirement_id, completed_by, file_stored, file_name, file_mime) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(found.student.id_number, found.requirement.id, req.user.name, req.file.filename, originalName, req.file.mimetype);
    removeStoredFiles(old);
    res.status(201).json({ success: true });
  });
});

app.get('/api/students/:id_number/requirements/:requirement_id/file', (req, res) => {
  const row = db.prepare('SELECT file_stored, file_name, file_mime FROM student_requirements WHERE id_number = ? AND requirement_id = ?')
    .get(req.params.id_number, req.params.requirement_id);
  if (!row?.file_stored) return res.status(404).json({ error: 'הקובץ לא נמצא' });
  res.setHeader('Content-Type', row.file_mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(row.file_name || 'file')}`);
  res.sendFile(path.join(requirementFilesDir, path.basename(row.file_stored)), (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'הקובץ לא נמצא' });
  });
});

app.get('/api/reports/track', (req, res) => {
  const track = String(req.query.track || '').trim();
  const year = String(req.query.year || '').trim();
  if (!track) return res.status(400).json({ error: 'יש לבחור מסלול' });
  if (!year) return res.status(400).json({ error: 'יש לבחור שנה' });

  const students = db.prepare('SELECT * FROM students ORDER BY name').all();
  const exams = db.prepare('SELECT * FROM exams ORDER BY created_at DESC').all();
  const gradeRows = db.prepare(`
    SELECT e.id AS exam_id, c.id_number, g.grade
    FROM exam_codes c
    JOIN exams e ON e.id = c.exam_id
    LEFT JOIN exam_grades g ON g.code = c.code
    WHERE e.track = ? OR e.track IS NULL
  `).all(track);

  const gradesByExam = {};
  for (const row of gradeRows) {
    if (!gradesByExam[row.exam_id]) gradesByExam[row.exam_id] = {};
    if (row.grade != null) gradesByExam[row.exam_id][row.id_number] = row.grade;
  }

  const report = buildTrackReport(students, exams, track, year, gradesByExam);
  res.json(report);
});

app.get('/api/reports/classes', (_req, res) => {
  const rows = db.prepare(`
    SELECT year, COALESCE(parallel, '') AS parallel, COUNT(*) AS count
    FROM students
    WHERE year IS NOT NULL AND year != ''
      AND year != 'בוגרות'
    GROUP BY year, parallel
    ORDER BY year, parallel
  `).all();
  res.json(rows.map(row => {
    const className = buildClassName(row.year, row.parallel);
    return {
      parallel: `${row.year}_${row.parallel}`,
      class_name: className,
      label: `כיתה ${className}`,
      count: row.count
    };
  }));
});

app.get('/api/reports/tracks', (_req, res) => {
  const rows = db.prepare("SELECT track FROM students WHERE year IS NOT NULL AND year != '' AND year != 'בוגרות'").all();
  const counts = new Map();
  for (const row of rows) {
    for (const track of splitTrackValues(row.track)) counts.set(track, (counts.get(track) || 0) + 1);
  }
  res.json([...counts].map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name, 'he')));
});

app.get('/api/reports/data', (req, res) => {
  const scope = String(req.query.scope || '');
  const className = String(req.query.class_name || '').trim();
  const track = String(req.query.track || '').trim();
  if (!['class', 'school', 'track'].includes(scope)) {
    return res.status(400).json({ error: 'יש לבחור סוג דוח' });
  }
  if (scope === 'class' && !className) return res.status(400).json({ error: 'יש לבחור כיתה' });
  if (scope === 'track' && !track) return res.status(400).json({ error: 'יש לבחור מסלול' });

  const students = db.prepare(`
    SELECT id_number, name, year, parallel, track, extra_data, photo_url, birth_date, birth_date_hebrew
    FROM students ORDER BY name
  `).all();
  const exams = db.prepare('SELECT id, name, year, track FROM exams').all();
  const gradesByExam = {};
  const gradeRows = db.prepare(`
    SELECT c.id_number, e.id AS exam_id, g.grade
    FROM exam_codes c
    JOIN exams e ON e.id = c.exam_id
    LEFT JOIN exam_grades g ON g.code = c.code
  `).all();
  for (const row of gradeRows) {
    if (row.grade == null) continue;
    if (!gradesByExam[row.exam_id]) gradesByExam[row.exam_id] = {};
    gradesByExam[row.exam_id][row.id_number] = row.grade;
  }
  const permissions = getUserPermissions(req.user.role);
  const includeProfileData = req.user.role === 'admin' || Boolean(permissions.students?.view);
  res.json(buildScopedStudentReport(students, exams, gradesByExam, {
    scope, className, track, includeProfileData
  }));
});

app.get('/api/reports/class', (req, res) => {
  const className = String(req.query.class_name || req.query.year || '').trim();
  if (!className) return res.status(400).json({ error: 'יש לבחור כיתה' });

  const { year } = (() => {
    const raw = className.replace(/\s+/g, ' ').trim();
    const match = raw.match(/^([א-ת]+)(\d+)?$/);
    return match ? { year: match[1] } : { year: raw };
  })();

  const students = db.prepare('SELECT id_number, name, year, parallel, extra_data FROM students ORDER BY name').all();
  const exams = db.prepare('SELECT * FROM exams WHERE year IS NULL OR year = ? ORDER BY created_at DESC').all(year);
  const gradeRows = db.prepare(`
    SELECT e.id AS exam_id, c.id_number, g.grade
    FROM exam_codes c
    JOIN exams e ON e.id = c.exam_id
    LEFT JOIN exam_grades g ON g.code = c.code
    WHERE e.year IS NULL OR e.year = ?
  `).all(year);

  const gradesByExam = {};
  for (const row of gradeRows) {
    if (!gradesByExam[row.exam_id]) gradesByExam[row.exam_id] = {};
    if (row.grade != null) gradesByExam[row.exam_id][row.id_number] = row.grade;
  }

  res.json(minimizeClassReport(buildClassReport(students, exams, gradesByExam, className)));
});

app.get('/api/tracks/:id/stats', (req, res) => {
  const track = db.prepare('SELECT * FROM tracks WHERE id = ?').get(req.params.id);
  if (!track) return res.status(404).json({ error: 'המסלול לא נמצא' });
  const names = new Set([track.name, ...db.prepare('SELECT name FROM tracks WHERE merged_into = ?').all(track.id).map((t) => t.name)]);
  const students = db.prepare('SELECT id_number, name, track, year FROM students').all()
    .filter((s) => [...names].some((name) => studentHasTrack(s.track, name)));
  const requirements = db.prepare('SELECT id, title, required, requires_file, years FROM track_requirements WHERE track_id = ? ORDER BY sort_order, id').all(track.id);
  const done = new Set(
    db.prepare('SELECT id_number, requirement_id FROM student_requirements WHERE requirement_id IN (SELECT id FROM track_requirements WHERE track_id = ?)')
      .all(track.id).map((r) => `${r.id_number}:${r.requirement_id}`)
  );
  res.json({
    track: track.name,
    total_students: students.length,
    requirements: requirements.map((r) => {
      const applicable = students.filter((s) => requirementAppliesTo(r, s));
      return {
        ...r,
        applicable_count: applicable.length,
        completed_count: applicable.filter((s) => done.has(`${s.id_number}:${r.id}`)).length
      };
    }),
    students: students.map((s) => {
      const applicable = requirements.filter((r) => requirementAppliesTo(r, s));
      const completed = applicable.filter((r) => done.has(`${s.id_number}:${r.id}`)).map((r) => r.id);
      return {
        id_number: s.id_number,
        name: s.name,
        year: normalizeTrackName(s.year),
        applicable: applicable.map((r) => r.id),
        completed,
        missing_required: applicable.filter((r) => r.required && !completed.includes(r.id)).length
      };
    })
  });
});

app.post('/api/students/import', xlsxUpload.single('file'), (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (!req.file) return res.status(400).json({ error: 'לא נבחר קובץ' });
  try {
    const rows = parseStudentWorkbook(req.file.buffer);

    const upsert = db.prepare(`
      INSERT INTO students (id_number, name, phone, phone_code, track, year, birth_date, birth_date_hebrew, address, parallel, class_name, extra_data)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id_number) DO UPDATE SET
        name=excluded.name,
        phone=excluded.phone,
        phone_code=excluded.phone_code,
        track=excluded.track,
        year=excluded.year,
        birth_date=excluded.birth_date,
        birth_date_hebrew=excluded.birth_date_hebrew,
        address=excluded.address,
        parallel=excluded.parallel,
        class_name=excluded.class_name,
        extra_data=excluded.extra_data
    `);
    const getExistingStudent = db.prepare('SELECT * FROM students WHERE id_number = ?');

    let imported = 0, skipped = 0, withBirthDate = 0, withAddress = 0, withPhoneCode = 0;
    let mergedExisting = 0, addedExtraFields = 0, withGovPassword = 0;

    const pickValue = (existingValue, incomingValue) => {
      const current = String(existingValue || '').trim();
      if (current) return current;
      const next = String(incomingValue || '').trim();
      return next || null;
    };

    const mergeTrackValues = (existingValue, incomingValue) => {
      const values = [];
      const add = (rawValue) => {
        const cleaned = normalizeTrackName(rawValue);
        if (!cleaned) return;
        const exists = values.some((value) => normalizeTrackName(value).toLocaleLowerCase() === cleaned.toLocaleLowerCase());
        if (!exists) values.push(cleaned);
      };
      add(existingValue);
      add(incomingValue);
      return values.join(' / ');
    };

    const importMany = db.transaction((rows) => {
      for (const row of rows) {
        const id_number = normalizeIdNumber(row.id_number || '');
        const name = String(row.name || '').trim();
        const phone = String(row.phone || '').trim();
        const phone_code = String(row.phone_code || '').trim();
        const track = String(row.track || '').trim();
        const year = String(row.year || '').trim();
        const birth_date = normalizeBirthDate(row.birth_date);
        const birth_date_hebrew = normalizeHebrewBirthDate(row.birth_date_hebrew);
        const address = String(row.address || '').trim();
        const extraFields = row.extra_fields || {};

        const existing = getExistingStudent.get(id_number);
        if (!id_number) { skipped++; continue; }
        if (!name && !existing) { skipped++; continue; }
        if (existing) mergedExisting++;

        const existingExtra = parseExtraData(existing?.extra_data);
        const mergedExtra = mergeStudentExtraFields(existingExtra, extraFields);
        addedExtraFields += mergedExtra.added;
        if (mergedExtra.passwordsImported) withGovPassword++;

        const mergedName = pickValue(existing?.name, name);
        const mergedPhone = pickValue(existing?.phone, phone);
        const mergedPhoneCode = pickValue(existing?.phone_code, phone_code);
        const mergedTrack = mergeTrackValues(existing?.track, track);
        const mergedYear = pickValue(existing?.year, year);
        const mergedParallel = mergedYear === 'ג'
          ? null
          : pickValue(existing?.parallel, String(extraFields.parallel || extraFields['מקבילה'] || '').trim());
        const mergedBirthDate = birth_date || normalizeBirthDate(existing?.birth_date);
        const mergedBirthDateHebrew = birth_date_hebrew ||
          normalizeHebrewBirthDate(existing?.birth_date_hebrew) ||
          normalizeHebrewBirthDate(existingExtra['ת. לידה עברי'] || existingExtra['תאריך לידה עברי']) ||
          null;
        const mergedAddress = pickValue(existing?.address, address);
        const mergedClassName = buildStudentClassName(mergedYear, mergedParallel);

        upsert.run(
          id_number,
          mergedName,
          mergedPhone,
          mergedPhoneCode,
          mergedTrack,
          mergedYear,
          mergedBirthDate,
          mergedBirthDateHebrew,
          mergedAddress,
          mergedParallel || null,
          mergedClassName,
          JSON.stringify(mergedExtra.merged)
        );
        imported++;
        if (mergedBirthDate) withBirthDate++;
        if (mergedAddress) withAddress++;
        if (mergedPhoneCode) withPhoneCode++;
      }
    });
    importMany(rows);
    res.json({
      imported, skipped, withBirthDate, withAddress, withPhoneCode,
      withGovPassword, mergedExisting, addedExtraFields, total: rows.length
    });
  } catch (e) {
    console.error('Import error:', e);
    res.status(500).json({ error: 'שגיאה בקריאת הקובץ: ' + e.message });
  }
});

// ?? Categories ?????????????????????????????????????????????
app.get('/api/categories', (req, res) => {
  res.json(db.prepare(`
    SELECT c.*, p.name as parent_name
    FROM categories c
    LEFT JOIN categories p ON p.id = c.parent_id
    ORDER BY COALESCE(p.name, c.name), c.name
  `).all());
});
app.post('/api/categories', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const { name, icon, parent_id } = req.body;
  if (!name) return res.status(400).json({ error: 'שם קטגוריה חובה' });
  try {
    const result = db.prepare('INSERT INTO categories (name, icon, parent_id) VALUES (?, ?, ?)')
      .run(name, icon || '??', parent_id ?? null);
    res.json({ id: result.lastInsertRowid, name, icon: icon || '??', parent_id: parent_id ?? null });
  } catch { res.status(400).json({ error: 'קטגוריה כבר קיימת' }); }
});
app.delete('/api/categories/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const id = Number(req.params.id);
  const category = db.prepare('SELECT id FROM categories WHERE id=?').get(id);
  if (!category) return res.status(404).json({ error: 'הקטגוריה לא נמצאה' });
  db.prepare('DELETE FROM categories WHERE id=?').run(id);
  res.json({ success: true });
});

// ?? Equipment ??????????????????????????????????????????????
// Helper: build equipment status for a given date
function equipmentQuery(whereClause = '', dateParam = null) {
  // Always use parameterized queries - build query with placeholders
  if (dateParam) {
    return `
      SELECT e.*,
        CASE WHEN e.category = 'מצלמות אישיות' THEN 'ציוד צילום' ELSE e.category END as category,
        CASE WHEN e.category = 'מצלמות אישיות' THEN 'מצלמות אישיות' ELSE e.subcategory END as subcategory,
        CASE WHEN active.id IS NOT NULL THEN 1 ELSE 0 END as is_loaned,
        active.borrower_name, active.expected_return, active.loan_date, active.id as loan_id, active.borrower_phone, active.notes, active.track, active.location,
        CASE WHEN future.cnt > 0 THEN 1 ELSE 0 END as is_reserved,
        CASE WHEN EXISTS (
          SELECT 1 FROM equipment_maintenance m
          WHERE m.equipment_id = e.id AND m.status != 'resolved'
        ) THEN 1 ELSE 0 END AS is_under_maintenance
      FROM equipment e
      LEFT JOIN loans active ON active.equipment_id = e.id AND active.actual_return IS NULL
        AND active.loan_date <= ?
      LEFT JOIN (SELECT equipment_id, COUNT(*) as cnt FROM loans WHERE actual_return IS NULL AND loan_date > ? GROUP BY equipment_id) future
        ON future.equipment_id = e.id
      ${whereClause}
    `;
  } else {
    return `
      SELECT e.*,
        CASE WHEN e.category = 'מצלמות אישיות' THEN 'ציוד צילום' ELSE e.category END as category,
        CASE WHEN e.category = 'מצלמות אישיות' THEN 'מצלמות אישיות' ELSE e.subcategory END as subcategory,
        CASE WHEN active.id IS NOT NULL THEN 1 ELSE 0 END as is_loaned,
        active.borrower_name, active.expected_return, active.loan_date, active.id as loan_id, active.borrower_phone, active.notes, active.track, active.location,
        CASE WHEN future.cnt > 0 THEN 1 ELSE 0 END as is_reserved,
        CASE WHEN EXISTS (
          SELECT 1 FROM equipment_maintenance m
          WHERE m.equipment_id = e.id AND m.status != 'resolved'
        ) THEN 1 ELSE 0 END AS is_under_maintenance
      FROM equipment e
      LEFT JOIN loans active ON active.equipment_id = e.id AND active.actual_return IS NULL
        AND active.loan_date <= date('now')
      LEFT JOIN (SELECT equipment_id, COUNT(*) as cnt FROM loans WHERE actual_return IS NULL AND loan_date > date('now') GROUP BY equipment_id) future
        ON future.equipment_id = e.id
      ${whereClause}
    `;
  }
}

app.get('/api/equipment', (req, res) => {
  const dateStr = req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.date)) ? String(req.query.date) : null;
  if (dateStr) {
    res.json(db.prepare(equipmentQuery('', dateStr)).all(dateStr, dateStr));
  } else {
    res.json(db.prepare(equipmentQuery('', null)).all());
  }
});

// Generate a new unique barcode number
app.get('/api/equipment/new-barcode', (req, res) => {
  const ts = Date.now().toString().slice(-8);
  const rand = Math.floor(Math.random() * 100).toString().padStart(2, '0');
  res.json({ barcode: `SG-${ts}${rand}` });
});

app.get('/api/equipment/barcode/:barcode', (req, res) => {
  const row = db.prepare(equipmentQuery('WHERE e.barcode = ?', null)).get(req.params.barcode);
  if (!row) return res.status(404).json({ error: 'Equipment not found' });
  res.json(row);
});

app.get('/api/equipment/:id', (req, res) => {
  const row = db.prepare(equipmentQuery('WHERE e.id = ?')).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Equipment not found' });
  res.json(row);
});

function normalizeEquipmentName(value) {
  return String(value ?? '').trim().replace(/\s+/g, ' ');
}

function ensureUniqueEquipmentName(name, excludeId = null) {
  const trimmed = normalizeEquipmentName(name);
  if (!trimmed) return null;
  const existing = db.prepare(
    'SELECT id FROM equipment WHERE lower(name) = lower(?) AND (? IS NULL OR id != ?)'
  ).get(trimmed, excludeId, excludeId);
  return existing ? 'שם הציוד כבר קיים במערכת' : null;
}

app.post('/api/equipment', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const { barcode, name, category, subcategory, description, image_url, rental_price_per_day, overdue_price_per_day } = req.body;
  const normalizedName = normalizeEquipmentName(name);
  if (!normalizedName) return res.status(400).json({ error: 'שם הציוד הוא שדה חובה' });
  const duplicateError = ensureUniqueEquipmentName(normalizedName);
  if (duplicateError) return res.status(409).json({ error: duplicateError });

  try {
    const finalCategory = category === 'מחשב נייד' ? 'מחשב נייד' : category;
    const finalSubcategory = finalCategory === 'מחשב נייד' ? null : (subcategory || null);
    const finalRental = finalCategory === 'מחשב נייד' ? 0 : (rental_price_per_day || 0);
    const finalOverdue = finalCategory === 'מחשב נייד' ? 0 : (overdue_price_per_day || 0);

    const result = db.prepare(
      "INSERT INTO equipment (barcode, name, category, subcategory, description, image_url, rental_price_per_day, overdue_price_per_day, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))"
    ).run(barcode, normalizedName, finalCategory, finalSubcategory, description, image_url, finalRental, finalOverdue);
    res.json({ id: result.lastInsertRowid });
  } catch { res.status(400).json({ error: 'Barcode already exists' }); }
});

app.put('/api/equipment/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const { barcode, name, category, subcategory, description, image_url, rental_price_per_day, overdue_price_per_day } = req.body;
  const normalizedName = normalizeEquipmentName(name);
  if (!normalizedName) return res.status(400).json({ error: 'שם הציוד הוא שדה חובה' });
  const duplicateError = ensureUniqueEquipmentName(normalizedName, Number(req.params.id));
  if (duplicateError) return res.status(409).json({ error: duplicateError });

  const finalCategory = category === 'מחשב נייד' ? 'מחשב נייד' : category;
  const finalSubcategory = finalCategory === 'מחשב נייד' ? null : (subcategory || null);
  const finalRental = finalCategory === 'מחשב נייד' ? 0 : (rental_price_per_day || 0);
  const finalOverdue = finalCategory === 'מחשב נייד' ? 0 : (overdue_price_per_day || 0);

  db.prepare('UPDATE equipment SET barcode=?, name=?, category=?, subcategory=?, description=?, image_url=?, rental_price_per_day=?, overdue_price_per_day=? WHERE id=?')
    .run(barcode, normalizedName, finalCategory, finalSubcategory, description, image_url, finalRental, finalOverdue, req.params.id);
  res.json({ success: true });
});

app.delete('/api/equipment/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'מזהה ציוד לא תקין' });

  try {
    db.transaction(() => {
      db.prepare('DELETE FROM loans WHERE equipment_id=?').run(id);
      db.prepare('DELETE FROM equipment WHERE id=?').run(id);
    })();
    res.json({ success: true });
  } catch (error) {
    console.error('Delete equipment failed:', error);
    res.status(400).json({ error: 'לא ניתן למחוק ציוד עם השאלות שמורות' });
  }
});

app.get('/api/equipment/:id/barcode', async (req, res) => {
  const row = db.prepare('SELECT * FROM equipment WHERE id=?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Not found' });
  try {
    const png = await bwipjs.toBuffer({
      bcid: 'code128',
      text: row.barcode,
      scale: 3,
      height: 14,
      includetext: false,
      paddingwidth: 8,
      backgroundcolor: 'ffffff',
    });
    res.set('Content-Type', 'image/png');
    res.set('X-Equipment-Name', encodeURIComponent(row.name));
    res.set('X-Equipment-Barcode', row.barcode);
    res.send(png);
  } catch (e) {
    res.status(500).json({ error: 'Barcode generation failed' });
  }
});

// Subcategories per category
app.get('/api/subcategories/:category', (req, res) => {
  const rows = db.prepare(
    "SELECT DISTINCT subcategory FROM equipment WHERE category=? AND subcategory IS NOT NULL AND subcategory != '' ORDER BY subcategory"
  ).all(req.params.category);
  res.json(rows.map(r => r.subcategory));
});

// ?? Loans ??????????????????????????????????????????????????
app.get('/api/loans', (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const rows = db.prepare(`
    SELECT l.*, e.name as equipment_name, e.barcode, e.category,
      CASE WHEN l.actual_return IS NULL AND l.loan_date > ? THEN 1 ELSE 0 END as is_future
    FROM loans l
    JOIN equipment e ON e.id = l.equipment_id
    WHERE NOT (
      e.category = 'מצלמות אישיות' OR
      (e.category = 'ציוד צילום' AND e.subcategory = 'מצלמות אישיות')
    )
    ORDER BY l.actual_return IS NULL DESC, l.loan_date ASC, l.expected_return ASC
  `).all(today);
  res.json(rows);
});

app.get('/api/loans/payment-config', (_req, res) => {
  res.json({ provider: paymentConfig.provider, enabled: paymentConfig.provider !== 'disabled', isTest: paymentConfig.provider === 'mock' });
});

app.post('/api/loans/payment-sessions', async (req, res) => {
  try {
    res.json(await payments.startTokenizeSession({ userId: req.user.id, publicBaseUrl: paymentPublicBase(req) }));
  } catch (error) {
    if (error.cause) console.error('Payment session failed:', error.cause);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'שגיאה בפתיחת עמוד התשלום' });
  }
});

app.post('/api/loans/payment-sessions/:id/confirm', async (req, res) => {
  try {
    res.json(await payments.confirmTokenizeSession(req.params.id, req.user.id));
  } catch (error) {
    if (error.cause) console.error('Payment confirm failed:', error.cause);
    res.status(error.status || 500).json({ error: error.status ? error.message : 'שגיאה באימות הכרטיס' });
  }
});

app.get('/api/loans/overdue', (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const rows = db.prepare(`
    SELECT l.*, e.name as equipment_name, e.barcode, e.category
    FROM loans l
    JOIN equipment e ON e.id = l.equipment_id
    WHERE l.actual_return IS NULL
      AND l.loan_date <= ?
      AND l.expected_return < ?
      AND NOT (
        e.category = 'מצלמות אישיות' OR
        (e.category = 'ציוד צילום' AND e.subcategory = 'מצלמות אישיות')
      )
    ORDER BY l.expected_return ASC
  `).all(today, today);
  res.json(rows);
});

app.get('/api/loans/equipment/:equipmentId', (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const rows = db.prepare('SELECT * FROM loans WHERE equipment_id = ? ORDER BY loan_date DESC')
    .all(req.params.equipmentId);
  // tag each loan as future or not
  res.json(rows.map(l => ({ ...l, is_future: l.actual_return === null && l.loan_date > today ? 1 : 0 })));
});

app.post('/api/loans', (req, res) => {
  if (!getUserPermissions(req.user.role).loans?.create) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בהשאלות' });
  }
  const { equipment_id, borrower_name, borrower_phone, borrower_id_number, loan_date, expected_return, notes,
          loan_type, price_per_day, card_last4, card_expiry, card_holder, track, location,
          deposit_check, deposit_scan_url, hebrew_year } = req.body;
  const today = new Date().toISOString().split('T')[0];
  const normalizedPhone = String(borrower_phone ?? '').replace(/[^0-9]/g, '');
  if (borrower_phone != null && String(borrower_phone).trim() &&
      (!/^0\d{8,9}$/.test(normalizedPhone))) {
    return res.status(400).json({ error: 'מספר טלפון לא תקין' });
  }

  const eq = db.prepare('SELECT category, subcategory, overdue_price_per_day FROM equipment WHERE id=?').get(equipment_id);
  if (!eq) return res.status(404).json({ error: 'הציוד לא נמצא' });
  if (getEquipmentMaintenanceSummary(db, equipment_id) > 0) {
    return res.status(409).json({ error: 'הציוד נמצא בתחזוקה ולא ניתן להשאיל אותו כרגע' });
  }
  const isLaptop = eq && eq.category === 'מחשב נייד';
  const isPersonalCamera = eq && (
    eq.category === 'מצלמות אישיות' ||
    (eq.category === 'ציוד צילום' && eq.subcategory === 'מצלמות אישיות')
  );

  if (isPersonalCamera) {
    if (!borrower_name) return res.status(400).json({ error: 'שם השואל חובה' });
    if (!notes || !String(notes).trim()) return res.status(400).json({ error: 'חובה לכתוב מה קיבלה בנוסף למצלמה' });
    if (deposit_check && !deposit_scan_url) return res.status(400).json({ error: 'נא להעלות סריקת שיק/פיקדון' });

    const active = db.prepare('SELECT id FROM loans WHERE equipment_id=? AND actual_return IS NULL').get(equipment_id);
    if (active) return res.status(400).json({ error: 'המצלמה כבר הוזמנה' });

    const loanStart = '2026-09-01';
    const loanEnd = '2027-06-30';

    const result = db.prepare(
      `INSERT INTO loans (equipment_id, borrower_name, borrower_phone, borrower_id_number, loan_date, expected_return, notes,
        loan_type, payment_status, track, location, deposit_check, deposit_scan_url, hebrew_year)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'loan', 'none', ?, ?, ?, ?, ?)`
    ).run(equipment_id, borrower_name, normalizedPhone, borrower_id_number || null, loanStart, loanEnd, notes,
      track || 'גרפיקה א', location || null, Number(Boolean(deposit_check)), deposit_scan_url || null, hebrew_year || 'תשפ"ז');
    return res.json({ id: result.lastInsertRowid });
  }

  if (!loan_date || !expected_return) return res.status(400).json({ error: 'תאריכים חסרים' });
  if (loan_date < today) return res.status(400).json({ error: 'תאריך ההתחלה לא יכול להיות בעבר' });
  if (expected_return < loan_date) return res.status(400).json({ error: 'תאריך ההחזרה חייב להיות אחרי תאריך ההתחלה' });

  const start = new Date(loan_date), end = new Date(expected_return);
  const days = Math.round((end - start) / (1000 * 60 * 60 * 24));
  if (days > 14) return res.status(400).json({ error: 'לא ניתן להשאיל/להשכיר ליותר מ-14 יום' });

  if (!isLaptop && (!card_last4 || !card_expiry || !card_holder)) return res.status(400).json({ error: 'פרטי אשראי חובה' });

  if (isLaptop) {
    const active = db.prepare('SELECT id FROM loans WHERE equipment_id=? AND actual_return IS NULL').get(equipment_id);
    if (active) return res.status(400).json({ error: 'המחשב כבר מושאל' });
    const result = db.prepare(
      `INSERT INTO loans (equipment_id, borrower_name, borrower_phone, borrower_id_number, loan_date, expected_return, notes, loan_type, payment_status, track, location)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'loan', 'none', ?, ?)`
    ).run(equipment_id, borrower_name, normalizedPhone, borrower_id_number || null, loan_date, expected_return, notes, track || null, location || null);
    return res.json({ id: result.lastInsertRowid });
  }

  const overlap = db.prepare(`
    SELECT id FROM loans
    WHERE equipment_id = ?
      AND actual_return IS NULL
      AND loan_date <= ?
      AND expected_return >= ?
  `).get(equipment_id, expected_return, loan_date);
  if (overlap) return res.status(400).json({ error: 'הציוד כבר תפוס בתאריכים אלו' });

  // קביעת סטטוס תשלום: רק השכרות וציוד עם קנס איחור מקבלים 'pending'
  const hasPotentialCharge = (loan_type || 'loan') === 'rental' || Number(eq?.overdue_price_per_day || 0) > 0;
  const initialPaymentStatus = hasPotentialCharge ? 'pending' : 'none';

  // כרטיס: אם יש payment_method_id חדש נשמור אותו; אחרת נפול חזרה לנתוני כרטיס ידניים
  const { payment_method_id } = req.body;
  let paymentMethod = null;
  if (hasPotentialCharge && payments.provider) {
    paymentMethod = payment_method_id != null ? payments.getPaymentMethod(payment_method_id) : null;
    if (!paymentMethod || paymentMethod.provider !== payments.provider.name) {
      return res.status(400).json({ error: 'נדרש לסמן כרטיס אמצעי בעמוד התשלום לפני אישור ההשאלה', needsCard: true });
    }
  }

  const result = db.prepare(
    `INSERT INTO loans (equipment_id, borrower_name, borrower_phone, borrower_id_number, loan_date, expected_return, notes,
      loan_type, price_per_day, card_last4, card_expiry, card_holder, payment_method_id, payment_status, track, location)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(equipment_id, borrower_name, borrower_phone, borrower_id_number || null, loan_date, expected_return, notes,
        loan_type || 'loan', price_per_day || 0,
        paymentMethod?.last4 || card_last4 || null,
        paymentMethod?.expiry || card_expiry || null,
        paymentMethod?.holder || card_holder || null,
        paymentMethod?.id ?? null, initialPaymentStatus, track || null, location || null);
  logActivity(req.user.id, 'יצרה השאלת ציוד', 'equipment', equipment_id, borrower_name);
  res.json({ id: result.lastInsertRowid });
});

app.put('/api/loans/:id/return', (req, res) => {
  if (!getUserPermissions(req.user.role).loans?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בהשאלות' });
  }
  const today = new Date().toISOString().split('T')[0];
  const loan = db.prepare('SELECT l.*, e.rental_price_per_day, e.overdue_price_per_day FROM loans l JOIN equipment e ON e.id = l.equipment_id WHERE l.id=?').get(req.params.id);
  if (!loan) return res.status(404).json({ error: 'השאלה לא נמצאה' });
  if (loan.loan_date > today) return res.status(400).json({ error: 'לא ניתן להחזיר לפני תאריך ההשאלה' });

  const { amount: chargeAmount, isOverdue } = computeLoanCharge(loan, today);

  // הקפאת ההחזרה עד לתשלום: סכום חיוב אינו נדרש אחרי תשלום
  if (chargeAmount > 0 && loan.payment_status !== 'charged') {
    return res.status(402).json({
      error: 'נדרש תשלום לפני החזרה', chargeAmount, isOverdue,
      hasCard: Boolean(loan.payment_method_id), card_last4: loan.card_last4 || null,
    });
  }

  const paymentStatus = chargeAmount > 0 ? 'charged' : 'none';
  db.prepare('UPDATE loans SET actual_return=?, payment_status=? WHERE id=?').run(today, paymentStatus, req.params.id);
  logActivity(req.user.id, 'החזירה ציוד', 'equipment', loan.equipment_id, loan.borrower_name);
  res.json({ success: true, chargeAmount, isOverdue });
});

app.put('/api/loans/:id/charge', async (req, res) => {
  if (!getUserPermissions(req.user.role).loans?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בהשאלות' });
  }
  const today = new Date().toISOString().split('T')[0];
  const loan = db.prepare('SELECT l.*, e.rental_price_per_day, e.overdue_price_per_day FROM loans l JOIN equipment e ON e.id = l.equipment_id WHERE l.id=?').get(req.params.id);
  if (!loan) return res.status(404).json({ error: 'השאלה לא נמצאה' });
  if (loan.actual_return) return res.status(400).json({ error: 'הציוד כבר הוחזר' });
  if (loan.payment_status === 'charged') return res.json({ success: true, alreadyCharged: true, message: 'ההשאלה כבר חויבה' });

  const { amount } = computeLoanCharge(loan, today);
  if (!(amount > 0)) return res.status(400).json({ error: 'אין סכום לחיוב בהשאלה זו' });

  if (!payments.provider) {
    // אין ספק תשלום (PAYMENT_PROVIDER=disabled): רישום תשלום ידני בקופה
    const stamp = new Date().toISOString();
    db.transaction(() => {
      db.prepare(`INSERT INTO payment_transactions (loan_id, provider, amount, status, created_by, created_at, completed_at)
        VALUES (?, 'manual', ?, 'approved', ?, ?, ?)`).run(loan.id, amount, req.user.id, stamp, stamp);
      db.prepare("UPDATE loans SET payment_status='charged' WHERE id=?").run(loan.id);
    })();
    return res.json({ success: true, amount, manual: true, message: `נרשם תשלום ידני של ${amount} ₪` });
  }

  try {
    const methodId = req.body?.payment_method_id != null ? Number(req.body.payment_method_id) : undefined;
    const result = await payments.chargeLoan({ loanId: loan.id, amount, paymentMethodId: methodId, userId: req.user.id });
    if (result.alreadyCharged) return res.json({ success: true, alreadyCharged: true, message: 'ההשאלה כבר חויבה' });
    if (!result.ok) {
      return res.status(402).json({ error: `החיוב נדחה: ${result.message}`, declined: true, amount, card_last4: result.last4 || null });
    }
    logActivity(req.user.id, `חיוב ${amount} ₪ על השאלת ציוד`, 'equipment', loan.equipment_id, loan.borrower_name);
    const { last4, approvalNumber } = result.transaction;
    res.json({
      success: true, amount, card_last4: last4, approval_number: approvalNumber, isTest: payments.provider.isTest,
      message: `חויב סך של ${amount} ₪ לכרטיס *${last4}${approvalNumber ? ` (אישור ${approvalNumber})` : ''}`,
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message || 'שגיאה בחיוב', needsCard: Boolean(error.needsCard) });
  }
});

app.delete('/api/loans/:id', (req, res) => {
  if (!getUserPermissions(req.user.role).loans?.delete) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בהשאלות' });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'מזהה לא תקין' });
  const loan = db.prepare(`
    SELECT l.*, e.name AS equipment_name FROM loans l
    JOIN equipment e ON e.id = l.equipment_id WHERE l.id = ?
  `).get(id);
  if (!loan) return res.status(404).json({ error: 'השאלה לא נמצאה' });
  // מוחקים תמונת deposit אם קיימת
  if (loan.deposit_scan_url) {
    const fname = require('path').basename(loan.deposit_scan_url);
    require('fs').rm(require('path').join(uploadsDir, fname), { force: true }, () => {});
  }
  db.prepare('DELETE FROM loans WHERE id=?').run(id);
  logActivity(req.user.id, 'מחקה השאלה', 'equipment', loan.equipment_id, loan.borrower_name);
  res.json({ success: true });
});

// ?? Order receipt barcode ????????????????????????????????
app.get('/api/loans/receipt-barcode/:id', async (req, res) => {
  try {
    const png = await bwipjs.toBuffer({
      bcid: 'code128',
      text: `ORDER-${req.params.id}`,
      scale: 3,
      height: 16,
      includetext: true,
      textxalign: 'center',
      backgroundcolor: 'ffffff',
    });
    res.set('Content-Type', 'image/png');
    res.send(png);
  } catch (e) {
    res.status(500).json({ error: 'Barcode generation failed' });
  }
});

// ?? Laptop overdue ????????????????????????????????????????

function getLaptopOverdue() {
  const today = new Date().toISOString().split('T')[0];
  return db.prepare(`
    SELECT l.*, e.name as equipment_name, e.category
    FROM loans l JOIN equipment e ON e.id = l.equipment_id
    WHERE e.category = 'מחשב נייד'
      AND l.actual_return IS NULL
      AND l.loan_date <= ?
  `).all(today);
}

app.get('/api/laptops/overdue', (req, res) => {
  res.json(getLaptopOverdue());
});

// ?? Approval Types ??????????????????????????????????????
db.exec(`
  CREATE TABLE IF NOT EXISTS approval_types (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    template TEXT NOT NULL,
    signature TEXT NOT NULL DEFAULT 'principal',
    type TEXT NOT NULL DEFAULT 'regular'
  );
`);

const approvalTypeCols = db.prepare("PRAGMA table_info(approval_types)").all().map(c => c.name);
if (!approvalTypeCols.includes('type')) db.exec("ALTER TABLE approval_types ADD COLUMN type TEXT NOT NULL DEFAULT 'regular'");

// Approval requests — workflow: student submits → secretary approves → (optional) principal approves → issued
db.exec(`
  CREATE TABLE IF NOT EXISTS approval_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    approval_type_id INTEGER NOT NULL REFERENCES approval_types(id) ON DELETE CASCADE,
    student_id_number TEXT NOT NULL REFERENCES students(id_number) ON DELETE CASCADE,
    requester_note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK (status IN ('pending','approved','rejected','issued')),
    requires_principal INTEGER NOT NULL DEFAULT 0,
    reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TEXT,
    reviewer_note TEXT NOT NULL DEFAULT '',
    principal_approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    principal_approved_at TEXT,
    issued_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    issued_at TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS approval_requests_student_idx ON approval_requests(student_id_number, created_at DESC);
  CREATE INDEX IF NOT EXISTS approval_requests_status_idx ON approval_requests(status, created_at DESC);
  CREATE INDEX IF NOT EXISTS approval_requests_type_idx ON approval_requests(approval_type_id);
`);

// ── Approval Requests API ──────────────────────────────────────────────

// GET /api/approval-requests — list (admin/secretary: all; others: own)
app.get('/api/approval-requests', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approvals?.view) return res.status(403).json({ error: 'אין הרשאת צפייה באישורים' });

  const statusFilter = req.query.status ? String(req.query.status) : null;
  const studentFilter = req.query.student_id ? String(req.query.student_id) : null;
  // חיפוש חופשי לפי שם התלמידה או ת"ז
  const textFilter = req.query.q ? String(req.query.q).trim().slice(0, 100) : '';
  const typeFilter = req.query.type_id ? Number(req.query.type_id) : null;
  const page = Math.max(1, Number(req.query.page) || 1);
  const perPage = Math.min(100, Number(req.query.per_page) || 30);
  const offset = (page - 1) * perPage;

  const conditions = ['1=1'];
  const params = [];

  // non-admin/secretary see only requests they can process
  const isStaff = ['admin','secretary','laborant'].includes(req.user.role) ||
    perms.approvals?.edit || perms.approval_review?.view;
  // הקיוסק: חשבון שרשאי להגיש בקשות רואה את הבקשות של התלמידה שהזינה ת"ז
  const kioskStudentLookup = Boolean(studentFilter) && perms.approvals?.create;
  if (!isStaff && !kioskStudentLookup) {
    // regular user: only their own students' requests (via coordinator_track)
    if (req.user.coordinator_track) {
      conditions.push('s.track LIKE ?');
      params.push(`%${req.user.coordinator_track}%`);
    } else {
      return res.json({ rows: [], total: 0, page, per_page: perPage });
    }
  }

  if (statusFilter) { conditions.push('ar.status = ?'); params.push(statusFilter); }
  if (studentFilter) { conditions.push('ar.student_id_number = ?'); params.push(studentFilter); }
  if (textFilter) {
    conditions.push("(s.name LIKE ? ESCAPE '\\' OR ar.student_id_number LIKE ? ESCAPE '\\')");
    const like = `%${textFilter.replace(/[\\%_]/g, char => `\\${char}`)}%`;
    params.push(like, like);
  }
  if (typeFilter) { conditions.push('ar.approval_type_id = ?'); params.push(typeFilter); }

  const total = db.prepare(`
    SELECT COUNT(*) AS c FROM approval_requests ar
    JOIN students s ON s.id_number = ar.student_id_number
    WHERE ${conditions.join(' AND ')}
  `).get(...params).c;

  const rows = db.prepare(`
    SELECT
      ar.*,
      s.name AS student_name, s.year AS student_year, s.track AS student_track,
      at.name AS approval_type_name, at.type AS approval_type_kind, at.signature AS approval_signature,
      at.template AS approval_template,
      u_rev.name AS reviewer_name,
      u_iss.name AS issuer_name
    FROM approval_requests ar
    JOIN students s ON s.id_number = ar.student_id_number
    JOIN approval_types at ON at.id = ar.approval_type_id
    LEFT JOIN users u_rev ON u_rev.id = ar.reviewed_by
    LEFT JOIN users u_iss ON u_iss.id = ar.issued_by
    WHERE ${conditions.join(' AND ')}
    ORDER BY
      CASE ar.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
      ar.created_at DESC
    LIMIT ? OFFSET ?
  `).all(...params, perPage, offset);

  res.json({ rows, total, page, per_page: perPage });
});

// GET /api/approval-requests/stats — counts per status
app.get('/api/approval-requests/stats', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approvals?.view) return res.json({ pending: 0, approved: 0, rejected: 0, issued: 0 });

  const stats = db.prepare(`
    SELECT status, COUNT(*) AS c FROM approval_requests GROUP BY status
  `).all();
  const result = { pending: 0, approved: 0, rejected: 0, issued: 0 };
  for (const row of stats) result[row.status] = row.c;
  res.json(result);
});

// GET /api/approval-requests/:id
app.get('/api/approval-requests/:id', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approvals?.view) return res.status(403).json({ error: 'אין הרשאת צפייה' });
  const id = Number(req.params.id);
  const row = db.prepare(`
    SELECT ar.*,
      s.name AS student_name, s.year AS student_year, s.track AS student_track,
      s.id_number AS student_id_number, s.birth_date, s.address, s.phone,
      at.name AS approval_type_name, at.type AS approval_type_kind,
      at.signature AS approval_signature, at.template AS approval_template,
      u_rev.name AS reviewer_name, u_iss.name AS issuer_name
    FROM approval_requests ar
    JOIN students s ON s.id_number = ar.student_id_number
    JOIN approval_types at ON at.id = ar.approval_type_id
    LEFT JOIN users u_rev ON u_rev.id = ar.reviewed_by
    LEFT JOIN users u_iss ON u_iss.id = ar.issued_by
    WHERE ar.id = ?
  `).get(id);
  if (!row) return res.status(404).json({ error: 'הבקשה לא נמצאה' });
  res.json(row);
});

// POST /api/approval-requests — submit a new request
app.post('/api/approval-requests', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approvals?.create) return res.status(403).json({ error: 'אין הרשאה להגיש בקשת אישור' });

  // "אישור אחר": בלי סוג קיים, עם פירוט של האישור המבוקש
  const requestedType = approvalRequests.cleanRequestedType(req.body?.requested_type);
  const typeId = Number(req.body?.approval_type_id) || (requestedType ? approvalRequests.getOtherTypeId(db) : 0);
  const studentId = String(req.body?.student_id_number || '').trim();
  const note = String(req.body?.requester_note || '').trim().slice(0, 500);
  const requiresPrincipal = req.body?.requires_principal ? 1 : 0;

  if (!typeId || !studentId) return res.status(400).json({ error: 'סוג אישור ות"ז תלמידה חובה' });

  const approvalType = db.prepare('SELECT id, name, type FROM approval_types WHERE id = ?').get(typeId);
  if (!approvalType) return res.status(404).json({ error: 'סוג האישור לא נמצא' });
  const isOther = approvalRequests.isOtherType(approvalType);
  if (isOther) {
    const requestedError = approvalRequests.validateRequestedType(requestedType);
    if (requestedError) return res.status(400).json({ error: requestedError });
  }

  const student = db.prepare('SELECT id_number FROM students WHERE id_number = ?').get(studentId);
  if (!student) return res.status(404).json({ error: 'התלמידה לא נמצאה' });

  // Check for existing pending request for same type+student
  const existing = !isOther && db.prepare(`
    SELECT id FROM approval_requests
    WHERE approval_type_id = ? AND student_id_number = ? AND status IN ('pending','approved')
  `).get(typeId, studentId);
  if (existing) {
    return res.status(409).json({ error: 'כבר קיימת בקשה פתוחה לסוג אישור זה עבור תלמידה זו' });
  }

  const result = db.prepare(`
    INSERT INTO approval_requests
      (approval_type_id, student_id_number, requester_note, requires_principal, created_by, requested_type)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(typeId, studentId, note, requiresPrincipal, req.user.id, isOther ? requestedType : '');

  // Log activity
  db.prepare(`
    INSERT INTO activity_log (user_id, action, item_type, item_id, details)
    VALUES (?, 'create', 'approval_request', ?, ?)
  `).run(req.user.id, String(result.lastInsertRowid), `בקשה ל${isOther ? requestedType : approvalType.name}`);

  // Notify secretaries/admins about the new request
  try {
    const student = db.prepare('SELECT name FROM students WHERE id_number = ?').get(studentId);
    // רק מי שרשאית לאשר בקשות מקבלת התראה
    const reviewers = db.prepare(`
      SELECT u.id FROM users u
      WHERE u.active = 1 AND (
        u.role = 'admin' OR EXISTS (
          SELECT 1 FROM role_permissions rp
          WHERE rp.role_key = u.role AND rp.permission_key = 'approval_review'
            AND rp.action = 'view' AND rp.enabled = 1
        )
      )
    `).all();
    for (const reviewer of reviewers) {
      sendNotification(db, reviewer.id, {
        type: 'page_access_requests',
        title: 'בקשת אישור חדשה',
        body: `${student?.name || studentId} ביקשה ${isOther ? requestedType : approvalType.name}`,
        url: '/approvals/workflow'
      }).catch(() => {});
    }
  } catch {}

  res.status(201).json({ id: Number(result.lastInsertRowid) });
});

// PATCH /api/approval-requests/:id/review — approve or reject (secretary/admin)
app.patch('/api/approval-requests/:id/review', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approval_review?.view) return res.status(403).json({ error: 'אין לך הרשאה לאשר בקשות אישור' });

  const id = Number(req.params.id);
  const decision = req.body?.decision; // 'approved' | 'rejected'
  const note = String(req.body?.note || '').trim().slice(0, 500);

  if (!['approved','rejected'].includes(decision)) {
    return res.status(400).json({ error: 'decision חייב להיות "approved" או "rejected"' });
  }

  const request = db.prepare('SELECT * FROM approval_requests WHERE id = ?').get(id);
  if (!request) return res.status(404).json({ error: 'הבקשה לא נמצאה' });
  if (request.status !== 'pending') {
    return res.status(409).json({ error: `לא ניתן לשנות סטטוס של בקשה במצב "${request.status}"` });
  }

  db.prepare(`
    UPDATE approval_requests
    SET status = ?, reviewed_by = ?, reviewed_at = datetime('now'),
        reviewer_note = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(decision, req.user.id, note, id);

  // If approval requires principal and was approved by secretary — stay in 'approved' for principal to issue
  // Activity log
  db.prepare(`
    INSERT INTO activity_log (user_id, action, item_type, item_id, details)
    VALUES (?, ?, 'approval_request', ?, ?)
  `).run(req.user.id, decision === 'approved' ? 'edit' : 'delete', String(id),
    decision === 'approved' ? 'אישור בקשה' : 'דחיית בקשה');

  res.json({ success: true, status: decision });
});

// PATCH /api/approval-requests/:id/issue — mark as issued (after printing)
app.patch('/api/approval-requests/:id/issue', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approval_review?.view) return res.status(403).json({ error: 'אין לך הרשאה להפיק אישורים' });

  const id = Number(req.params.id);
  const request = db.prepare('SELECT * FROM approval_requests WHERE id = ?').get(id);
  if (!request) return res.status(404).json({ error: 'הבקשה לא נמצאה' });
  if (request.status !== 'approved') {
    return res.status(409).json({ error: 'ניתן לסמן כהופק רק בקשות שאושרו' });
  }

  db.prepare(`
    UPDATE approval_requests
    SET status = 'issued', issued_by = ?, issued_at = datetime('now'), updated_at = datetime('now')
    WHERE id = ?
  `).run(req.user.id, id);

  db.prepare(`
    INSERT INTO activity_log (user_id, action, item_type, item_id, details)
    VALUES (?, 'edit', 'approval_request', ?, 'הפקה')
  `).run(req.user.id, String(id));

  res.json({ success: true });
});

// PATCH /api/approval-requests/:id/content — עריכת הכותרת והנוסח של האישור לפני ההפקה
app.patch('/api/approval-requests/:id/content', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approvals?.edit) return res.status(403).json({ error: 'אין הרשאה לערוך אישורים' });

  const id = Number(req.params.id);
  const request = db.prepare('SELECT status FROM approval_requests WHERE id = ?').get(id);
  if (!request) return res.status(404).json({ error: 'הבקשה לא נמצאה' });
  if (!approvalRequests.canEditContent(request.status)) {
    return res.status(409).json({ error: 'אפשר לערוך רק אישור שעוד לא הופק' });
  }
  const content = approvalRequests.cleanContent(req.body);
  if (content.error) return res.status(400).json({ error: content.error });

  db.prepare(`
    UPDATE approval_requests SET custom_title = ?, custom_body = ?, updated_at = datetime('now') WHERE id = ?
  `).run(content.title, content.body, id);
  res.json({ success: true, custom_title: content.title, custom_body: content.body });
});

// PATCH /api/approval-requests/:id/type — שיוך בקשת "אישור אחר" לסוג אישור (למשל סוג חדש שנוצר לפי הפירוט)
app.patch('/api/approval-requests/:id/type', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approvals?.edit) return res.status(403).json({ error: 'אין הרשאה' });

  const id = Number(req.params.id);
  const request = db.prepare('SELECT status FROM approval_requests WHERE id = ?').get(id);
  if (!request) return res.status(404).json({ error: 'הבקשה לא נמצאה' });
  if (!approvalRequests.canEditContent(request.status)) {
    return res.status(409).json({ error: 'אי אפשר לשנות סוג של אישור שכבר הופק או נדחה' });
  }
  const type = db.prepare('SELECT id, type FROM approval_types WHERE id = ?').get(Number(req.body?.approval_type_id));
  if (!type || approvalRequests.isOtherType(type)) return res.status(400).json({ error: 'יש לבחור סוג אישור קיים' });

  db.prepare(`
    UPDATE approval_requests SET approval_type_id = ?, updated_at = datetime('now') WHERE id = ?
  `).run(type.id, id);
  res.json({ success: true });
});

// DELETE /api/approval-requests/:id — cancel/delete a request
app.delete('/api/approval-requests/:id', (req, res) => {
  const perms = getUserPermissions(req.user.role);
  if (!perms.approvals?.delete) return res.status(403).json({ error: 'אין הרשאה למחוק בקשות' });

  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM approval_requests WHERE id = ?').run(id);
  if (!result.changes) return res.status(404).json({ error: 'הבקשה לא נמצאה' });
  res.json({ success: true });
});

// Migration: ensure אישור רווקה exists as single type
const singleExists = db.prepare("SELECT id FROM approval_types WHERE type='single'").get();
if (!singleExists) {
  db.prepare('INSERT INTO approval_types (name, template, signature, type) VALUES (?, ?, ?, ?)').run(
    'אישור רווקה',
    `מוסד לימודים: ${branding.name}\nשנת לימודים: {{שנה}}\n\nמאשרים בזאת כי הגב\' {{שם}}, ת.ז. {{תז}},\nילידת {{תאריך לידה}}, המתגוררת ב{{כתובת}},\nהינה תלמידה במוסדנו במסלול {{מסלול}}\nולמיטב ידיעתנו הינה רווקה.\n\nהאישור ניתן לפי בקשתה לצורך הגשה לרשויות.`,
    'principal', 'single');
}

// seed default approval types if empty
const approvalCount = db.prepare('SELECT COUNT(*) as c FROM approval_types').get().c;
if (approvalCount === 0) {
  const ins = db.prepare('INSERT INTO approval_types (name, template, signature) VALUES (?, ?, ?)');
  ins.run('אישור נוכחות',
    `לכל המעוניין,\n\nהנני לאשר שהתלמידה:\n\n{{שם}}\nמספר זהות: {{תז}}\nסטודנטית במוסדנו\nבשנת הלימודים {{שנה}}\nב${branding.name}`,
    'principal');
  ins.run('אישור לימודים',
    'לכל המעוניין,\n\nהרני לאשר בי התלמידה: {{שם}} מס\' ת.ז: {{תז}}\nלומדת כתלמידה מן המנין במוסדנו\nבין השנים: {{שנה}}\nבמגמת: {{מסלול}}\nבס"ך כולל של 2100 שעות\ל"הנ זכאית לדיפלמה מטעם מה"ט לאחר שתגיש פרויקט גמר.\n\nבברכה,\nההנהלה',
    'principal');
  db.prepare('INSERT INTO approval_types (name, template, signature, type) VALUES (?, ?, ?, ?)').run(
    'אישור 12 שנות לימוד',
    `לכל המעוניין,\n\nהתלמידה-{{שם}}\nמס\' זהות-{{תז}}\nסיימה במוסדנו, ${branding.name}\nאת 12 שנות תיכון בשנת {{שנה}},\nסמל מוסד ${branding.institutionCode}.\n\nבברכה,\n${branding.principalSignoff}`,
    'principal', 'regular');
}

db.prepare(`
  UPDATE approval_types
  SET template = REPLACE(template, 'תשפ"ו', '{{שנה}}')
  WHERE name = 'אישור 12 שנות לימוד'
    AND template LIKE '%תשפ"ו%'
`).run();

// סוג "אישור כללי" — לבקשות "אחר" שתלמידות שולחות מהקיוסק
if (!db.prepare("SELECT id FROM approval_types WHERE name = 'אישור כללי'").get()) {
  db.prepare('INSERT INTO approval_types (name, template, signature, type) VALUES (?, ?, ?, ?)').run(
    'אישור כללי',
    'לכל המעוניין,\n\nהריני לאשר כי {{שם}}, ת.ז. {{תז}},\nהיא תלמידה במוסדנו בשנת הלימודים {{שנה}}.\n\nבברכה,\nההנהלה',
    'secretary', 'regular');
}
approvalAssets.initializeApprovalAssetsSchema(db, name => fs.existsSync(path.join(signaturesDir, name)));
approvalRequests.initializeApprovalRequestsSchema(db);

app.get('/api/approval-types', (req, res) => {
  res.json(approvalAssets.listApprovalTypes(db));
});

// אם לא נשלחה רשימת חותמות (לקוח ישן), נבחרת החותמת לפי עמודת signature הישנה
function signerIdsFromBody(body) {
  if (body.signer_ids !== undefined) return approvalAssets.normalizeSignerIds(db, body.signer_ids);
  const legacyKey = body.signature === 'secretary' ? 'secretary' : 'principal';
  const row = db.prepare('SELECT id FROM approval_signers WHERE legacy_key = ?').get(legacyKey);
  return row ? [row.id] : [];
}

app.post('/api/approval-types', (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  const { name, template, type } = req.body;
  if (!name || !template) return res.status(400).json({ error: 'שם ותבנית חובה' });
  const approvalType = type === 'single' ? 'single' : 'regular';
  const signerIds = signerIdsFromBody(req.body);
  const signature = approvalAssets.legacySignatureFor(db, signerIds);
  const result = db.prepare('INSERT INTO approval_types (name, template, signature, type, signer_ids) VALUES (?, ?, ?, ?, ?)')
    .run(name, template, signature, approvalType, JSON.stringify(signerIds));
  res.json({ id: result.lastInsertRowid, name, template, signature, type: approvalType, signer_ids: signerIds });
});

app.put('/api/approval-types/:id', (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  const { name, template, type } = req.body;
  if (!name || !template) return res.status(400).json({ error: 'שם ותבנית חובה' });
  const signerIds = signerIdsFromBody(req.body);
  const result = db.prepare("UPDATE approval_types SET name=?, template=?, signature=?, type=?, signer_ids=? WHERE id=? AND type != 'other'")
    .run(name, template, approvalAssets.legacySignatureFor(db, signerIds), type === 'single' ? 'single' : 'regular',
      JSON.stringify(signerIds), req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'סוג האישור לא נמצא' });
  res.json({ success: true });
});

app.delete('/api/approval-types/:id', (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  if (Number(req.params.id) === approvalRequests.getOtherTypeId(db)) {
    return res.status(400).json({ error: 'אי אפשר למחוק את סוג "אישור אחר"' });
  }
  const background = approvalAssets.getTypeBackgroundFile(db, req.params.id);
  db.prepare('DELETE FROM approval_types WHERE id=?').run(req.params.id);
  if (background) removeApprovalImage(background);
  res.json({ success: true });
});

// בלאנק רקע לסוג אישור — מחליף את נייר המכתבים הקבוע בהדפסה של האישור הזה
app.get('/api/approval-types/:id/background', (req, res) => {
  sendApprovalImage(res, approvalAssets.getTypeBackgroundFile(db, req.params.id));
});

app.put('/api/approval-types/:id/background', readApprovalImage, (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  if (!req.file) return res.status(400).json({ error: 'יש לבחור קובץ תמונה (PNG, JPG או WebP)' });
  if (!db.prepare('SELECT id FROM approval_types WHERE id = ?').get(req.params.id)) {
    return res.status(404).json({ error: 'סוג האישור לא נמצא' });
  }
  const file = storeApprovalImage(req.file, 'background');
  if (!file) return res.status(400).json({ error: 'הקובץ אינו תמונת PNG, JPG או WebP תקינה' });
  const result = approvalAssets.setTypeBackground(db, req.params.id, file);
  if (result?.previousFile) removeApprovalImage(result.previousFile);
  res.json({ success: true });
});

app.delete('/api/approval-types/:id/background', (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  const result = approvalAssets.setTypeBackground(db, req.params.id, null);
  if (!result) return res.status(404).json({ error: 'סוג האישור לא נמצא' });
  if (result.previousFile) removeApprovalImage(result.previousFile);
  res.json({ success: true });
});

// חותמות: מנהלת, מזכירה, מורה או כל תפקיד אחר, כל אחת עם תמונת חתימה
app.get('/api/approval-signers', (req, res) => {
  res.json(approvalAssets.listSigners(db));
});

app.get('/api/approval-signers/:id/image', (req, res) => {
  sendApprovalImage(res, approvalAssets.getSignerFile(db, req.params.id));
});

app.post('/api/approval-signers', readApprovalImage, (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  const { title, error } = approvalAssets.cleanSignerTitle(req.body?.title);
  if (error) return res.status(400).json({ error });
  let file = null;
  if (req.file) {
    file = storeApprovalImage(req.file, 'signer');
    if (!file) return res.status(400).json({ error: 'הקובץ אינו תמונת PNG, JPG או WebP תקינה' });
  }
  res.json(approvalAssets.createSigner(db, title, file));
});

app.put('/api/approval-signers/:id', readApprovalImage, (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  const { title, error } = approvalAssets.cleanSignerTitle(req.body?.title);
  if (error) return res.status(400).json({ error });
  let file;
  if (req.file) {
    file = storeApprovalImage(req.file, 'signer');
    if (!file) return res.status(400).json({ error: 'הקובץ אינו תמונת PNG, JPG או WebP תקינה' });
  }
  const result = approvalAssets.updateSigner(db, Number(req.params.id), { title, file });
  if (!result) {
    if (file) removeApprovalImage(file);
    return res.status(404).json({ error: 'החותמת לא נמצאה' });
  }
  if (result.previousFile) removeApprovalImage(result.previousFile);
  res.json(result.signer);
});

app.delete('/api/approval-signers/:id', (req, res) => {
  if (!canManageApprovals(req)) return res.status(403).json({ error: 'הרשאה נדרשת' });
  const result = approvalAssets.deleteSigner(db, Number(req.params.id));
  if (!result) return res.status(404).json({ error: 'החותמת לא נמצאה' });
  if (result.file) removeApprovalImage(result.file);
  res.json({ success: true });
});

// ?? הדפסה צבעונית ???????????????????????????????????????
db.exec(`
  CREATE TABLE IF NOT EXISTS color_prints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_name TEXT NOT NULL,
    family_name TEXT NOT NULL,
    track TEXT NOT NULL,
    year_group TEXT NOT NULL,
    quota INTEGER NOT NULL DEFAULT 20,
    used INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS color_prints_track_idx ON color_prints(track, year_group);
`);

app.post('/api/color-prints/import', xlsxUpload.single('file'), (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (!req.file) return res.status(400).json({ error: 'לא נשלח קובץ' });
  let workbook;
  try { workbook = XLSX.read(req.file.buffer, { type: 'buffer' }); }
  catch { return res.status(400).json({ error: 'הקובץ אינו קובץ Excel תקין' }); }

  const rows = [];
  for (const sheetName of workbook.SheetNames) {
    const yearGroup = sheetName.trim();
    const sheet = workbook.Sheets[sheetName];
    // קריאה גולמית כמערך שורות — מאפשרת מציאת כותרות גם אם יש שורות ריקות בהתחלה
    const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    // מצא את שורת הכותרות — הראשונה שמכילה "משפחה" או "שם"
    let headerIdx = -1;
    for (let i = 0; i < raw.length; i++) {
      const cells = raw[i].map(c => String(c).trim());
      if (cells.includes('משפחה') || cells.includes('שם')) { headerIdx = i; break; }
    }
    if (headerIdx === -1) continue;
    const headers = raw[headerIdx].map(c => String(c).trim());
    const ci = name => headers.indexOf(name);
    const iFamily = ci('משפחה'), iName = ci('שם'), iTrack = ci('מסלול');
    const iQuota  = ci('כמות'),  iUsed  = ci('השתמשה');
    if (iFamily === -1 || iName === -1 || iTrack === -1) continue;
    for (let i = headerIdx + 1; i < raw.length; i++) {
      const r = raw[i];
      const familyName  = String(r[iFamily]  ?? '').trim();
      const studentName = String(r[iName]    ?? '').trim();
      const track       = String(r[iTrack]   ?? '').trim();
      const quota       = 20;
      const used        = parseInt(String(r[iUsed]  ?? '')) || 0;
      if (!familyName || !studentName || !track) continue;
      if (familyName === 'משפחה' || track === 'מסלול') continue; // שורת כותרת חוזרת
      rows.push({ yearGroup, familyName, studentName, track, quota, used });
    }
  }
  if (!rows.length) return res.status(400).json({ error: 'לא נמצאו שורות תקינות בקובץ' });

  const upsert = db.prepare(`
    INSERT INTO color_prints (student_name, family_name, track, year_group, quota, used, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT DO NOTHING
  `);
  // נקה ורייבא מחדש (כל גיליון מחדש)
  const yearGroups = [...new Set(rows.map(r => r.yearGroup))];
  const deleteOld = db.prepare('DELETE FROM color_prints WHERE year_group = ?');
  const importAll = db.transaction(() => {
    for (const yg of yearGroups) deleteOld.run(yg);
    for (const r of rows) upsert.run(r.studentName, r.familyName, r.track, r.yearGroup, r.quota, r.used);
  });
  importAll();
  res.json({ imported: rows.length, year_groups: yearGroups });
});

// רשימת כל הרשומות
app.get('/api/color-prints', (req, res) => {
  const rows = db.prepare(`
    SELECT id, student_name, family_name, track, year_group, quota, used,
           (quota - used) AS remaining, updated_at
    FROM color_prints
    ORDER BY year_group, track, family_name, student_name
  `).all();
  res.json(rows);
});

// ? שימוש נוסף
app.post('/api/color-prints/:id/use', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const row = db.prepare('SELECT id, quota, used FROM color_prints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'רשומה לא נמצאה' });
  if (row.used >= row.quota) return res.status(400).json({ error: 'מכסת ההדפסות נוצלה במלואה' });
  db.prepare(`UPDATE color_prints SET used = used + 1, updated_at = datetime('now') WHERE id = ?`).run(row.id);
  res.json({ success: true, used: row.used + 1, remaining: row.quota - row.used - 1 });
});

// עדכון ידני (עריכת מכסה / שימוש)
app.patch('/api/color-prints/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const row = db.prepare('SELECT id FROM color_prints WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'רשומה לא נמצאה' });
  const used = req.body?.used != null ? parseInt(req.body.used) : undefined;
  if (used === undefined) return res.status(400).json({ error: 'אין שדות לעדכון' });
  if (isNaN(used) || used < 0) return res.status(400).json({ error: 'שימוש לא תקין' });
  db.prepare(`UPDATE color_prints SET used = ?, quota = 20, updated_at = datetime('now') WHERE id = ?`).run(used, row.id);
  const updated = db.prepare('SELECT id, quota, used, (quota-used) AS remaining FROM color_prints WHERE id = ?').get(row.id);
  res.json({ success: true, ...updated });
});

// ?? Exams & barcode grades ???????????????????????????????
db.exec(`
  CREATE TABLE IF NOT EXISTS exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    track TEXT,
    year TEXT,
    exam_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS exam_templates (
    exam_id INTEGER PRIMARY KEY REFERENCES exams(id) ON DELETE CASCADE,
    template_type TEXT NOT NULL DEFAULT 'open',
    questions TEXT NOT NULL DEFAULT '[]',
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS exam_codes (
    code TEXT PRIMARY KEY,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    id_number TEXT NOT NULL,
    UNIQUE (exam_id, id_number)
  );
  CREATE TABLE IF NOT EXISTS exam_grades (
    code TEXT PRIMARY KEY REFERENCES exam_codes(code) ON DELETE CASCADE,
    grade REAL NOT NULL,
    graded_by INTEGER,
    graded_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS exam_codes_student_idx ON exam_codes(id_number);
`);
const examCols = db.prepare('PRAGMA table_info(exams)').all().map((c) => c.name);
if (!examCols.includes('start_time')) db.exec('ALTER TABLE exams ADD COLUMN start_time TEXT');
if (!examCols.includes('end_time')) db.exec('ALTER TABLE exams ADD COLUMN end_time TEXT');
if (!examCols.includes('subject')) db.exec('ALTER TABLE exams ADD COLUMN subject TEXT');
const examGrades = createExamGrades(db, { today: () => todayInIsrael() });

// רשימת מבחנים + סטטיסטיקות בסיסיות
app.get('/api/exams', (req, res) => {
  res.json(db.prepare(`
    SELECT e.*,
      (SELECT COUNT(*) FROM exam_codes c WHERE c.exam_id = e.id) AS codes_count,
      (SELECT COUNT(*) FROM exam_codes c JOIN exam_grades g ON g.code = c.code WHERE c.exam_id = e.id) AS graded_count,
      (SELECT ROUND(AVG(g.grade),1) FROM exam_codes c JOIN exam_grades g ON g.code = c.code WHERE c.exam_id = e.id) AS avg_grade
    FROM exams e ORDER BY e.created_at DESC
  `).all());
});

app.post('/api/exams', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'שם המבחן הוא שדה חובה' });
  const subject = String(req.body?.subject || '').trim() || null;
  const startTime = req.body?.start_time || null;
  const endTime = req.body?.end_time || null;
  const timeError = validateOptionalTimeRange(startTime, endTime);
  if (timeError) return res.status(400).json({ error: timeError });
  const result = db.prepare('INSERT INTO exams (name, subject, track, year, exam_date, start_time, end_time) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(name, subject, req.body?.track || null, req.body?.year || null, req.body?.exam_date || null, startTime, endTime);
  res.json({ id: result.lastInsertRowid });
});

app.delete('/api/exams/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const id = Number(req.params.id);
  const exam = db.prepare('SELECT id FROM exams WHERE id=?').get(id);
  if (!exam) return res.status(404).json({ error: 'המבחן לא נמצא' });
  db.prepare('DELETE FROM exams WHERE id=?').run(id);
  res.json({ success: true });
});

// תבנית מבחן (שאלות)
app.get('/api/exams/:id/template', (req, res) => {
  const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(req.params.id);
  if (!exam) return res.status(404).json({ error: 'מבחן לא נמצא' });
  const tmpl = db.prepare('SELECT * FROM exam_templates WHERE exam_id=?').get(req.params.id);
  if (!tmpl) return res.json({ exam_id: Number(req.params.id), template_type: 'open', questions: [] });
  let questions = [];
  try { questions = JSON.parse(tmpl.questions || '[]'); } catch { questions = []; }
  res.json({ ...tmpl, questions });
});

app.put('/api/exams/:id/template', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(req.params.id);
  if (!exam) return res.status(404).json({ error: 'מבחן לא נמצא' });
  const { template_type, questions } = req.body || {};
  const type = ['multiple_choice', 'open'].includes(template_type) ? template_type : 'open';
  let qs = [];
  try { qs = Array.isArray(questions) ? questions : JSON.parse(questions || '[]'); } catch { qs = []; }
  db.prepare(`
    INSERT INTO exam_templates (exam_id, template_type, questions, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(exam_id) DO UPDATE SET template_type=excluded.template_type, questions=excluded.questions, updated_at=excluded.updated_at
  `).run(Number(req.params.id), type, JSON.stringify(qs));
  res.json({ success: true });
});

// פרטי מבחן: כל התלמידות עם קוד/ציון
app.get('/api/exams/:id', (req, res) => {
  const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(req.params.id);
  if (!exam) return res.status(404).json({ error: 'מבחן לא נמצא' });
  const rows = db.prepare(`
    SELECT s.id_number, s.name, s.track, s.year, s.parallel, c.code, g.grade, g.graded_at
    FROM exam_codes c
    JOIN students s ON s.id_number = c.id_number
    LEFT JOIN exam_grades g ON g.code = c.code
    WHERE c.exam_id = ?
    ORDER BY s.name
  `).all(req.params.id).map(row => ({ ...row, class_name: buildStudentClassName(row.year, row.parallel) || null }));
  res.json({ ...exam, students: rows });
});

// הפקת ברקודים: לכיתה/מסלול ושנה או לתלמידה בודדת בכל המבחנים הפעילים
function encodeExamCode(examId, idNumber) {
  return `EX${examId}-${idNumber}`;
}

// רשימת כיתות (מקבילות) ייחודיות לסינון בהפקת מבחנים — הועבר לפני /:id_number

app.post('/api/exams/:id/codes', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') return res.status(403).json({ error: 'הרשאה נדרשת' });
  const exam = db.prepare('SELECT * FROM exams WHERE id=?').get(req.params.id);
  if (!exam) return res.status(404).json({ error: 'מבחן לא נמצא' });
  const { track, year, id_number, class_num, parallel } = req.body || {};
  let students;
  if (id_number) {
    students = db.prepare('SELECT * FROM students WHERE id_number = ?').all(String(id_number));
  } else if (class_num || parallel) {
    // סינון לפי כיתה — parallel הוא מפתח "class_name_parallel_num" כמו "ה_3"
    const parallelKey = String(parallel || class_num || '').trim();
    const [className, parallelNum] = parallelKey.includes('_') ? parallelKey.split('_') : ['', parallelKey];
    let all = db.prepare('SELECT * FROM students ORDER BY name').all();
    if (track) all = all.filter(s => studentHasTrack(s.track, track));
    students = all.filter(s => {
      if (className && parallelNum) {
        return String(s.class_name || '').trim() === className &&
               String(s.parallel || '').trim() === parallelNum;
      }
      // fallback: רק parallel
      if (s.parallel && String(s.parallel).trim() === parallelKey) return true;
      try {
        const extra = JSON.parse(s.extra_data || '{}');
        return String(extra['מקבילה'] || '').trim() === parallelKey;
      } catch { return false; }
    });
  } else {
    const conds = [];
    const params = [];
    if (year) { conds.push('year = ?'); params.push(String(year)); }
    const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
    students = db.prepare(`SELECT * FROM students ${where} ORDER BY name`).all(...params);
    if (track) students = students.filter((student) => studentHasTrack(student.track, track));
  }
  if (!students.length) return res.status(400).json({ error: 'לא נמצאו תלמידות מתאימות' });
  const insert = db.prepare('INSERT OR IGNORE INTO exam_codes (code, exam_id, id_number) VALUES (?, ?, ?)');
  const tx = db.transaction(() => {
    for (const s of students) insert.run(encodeExamCode(exam.id, s.id_number), exam.id, s.id_number);
  });
  tx();
  res.json({ created: students.length, students: students.map(mapStudentRow) });
});

// תמונת ברקוד לקוד מבחן
app.get('/api/exam-codes/:code/barcode', async (req, res) => {
  const row = db.prepare(`
    SELECT c.code, c.id_number, s.name, e.name AS exam_name
    FROM exam_codes c
    JOIN exams e ON e.id = c.exam_id
    JOIN students s ON s.id_number = c.id_number
    WHERE c.code = ?
  `).get(req.params.code);
  if (!row) return res.status(404).json({ error: 'קוד לא נמצא' });
  try {
    const png = await bwipjs.toBuffer({ bcid: 'code128', text: row.code, scale: 3, height: 12, includetext: false, paddingwidth: 8 });
    res.type('image/png');
    res.set('X-Student-Name', encodeURIComponent(row.name));
    res.send(png);
  } catch {
    res.status(500).json({ error: 'Barcode generation failed' });
  }
});

// סריקה/הזנת קוד ? פרטי המבחן והתלמידה + ציון קיים
app.get('/api/exam-codes/:code', (req, res) => {
  const row = db.prepare(`
    SELECT c.code, c.exam_id, c.id_number, s.name AS student_name, s.track, s.year,
      e.name AS exam_name, e.exam_date, g.grade, g.graded_at
    FROM exam_codes c
    JOIN exams e ON e.id = c.exam_id
    JOIN students s ON s.id_number = c.id_number
    LEFT JOIN exam_grades g ON g.code = c.code
    WHERE c.code = ?
  `).get(req.params.code.trim());
  if (!row) return res.status(404).json({ error: 'ברקוד לא מוכר' });
  res.json(row);
});

// רישום/עדכון ציון לברקוד
// ההרשאה נבדקת במסנן הכללי: "עדכון ציונים"
app.put('/api/exam-codes/:code/grade', (req, res) => {
  const code = req.params.code.trim();
  const row = db.prepare('SELECT exam_id, id_number FROM exam_codes WHERE code = ?').get(code);
  if (!row) return res.status(404).json({ error: 'ברקוד לא מוכר' });
  const grade = Number(req.body?.grade);
  if (req.body?.grade === '' || req.body?.grade == null || !Number.isFinite(grade) || grade < 0 || grade > 100) {
    return res.status(400).json({ error: 'ציון חייב להיות מספר בין 0 ל-100' });
  }
  // דרך אותה שמירה של ההזנה הידנית — כדי שגם ציון מסריקה יופיע בלוח המודעות של התלמידה
  examGrades.saveExamGrades(row.exam_id, [{ id_number: row.id_number, grade }], req.user?.id);
  res.json({ success: true, grade });
});

// ממוצעים: לפי תלמידה, מבחן, מסלול-שנה
app.get('/api/exams-stats/summary', (req, res) => {
  const byStudent = db.prepare(`
    SELECT s.id_number, s.name, s.track, s.year,
      COUNT(g.grade) AS graded, ROUND(AVG(g.grade),1) AS avg_grade,
      SUM(CASE WHEN g.grade IS NULL THEN 1 ELSE 0 END) AS missing
    FROM students s
    LEFT JOIN exam_codes c ON c.id_number = s.id_number
    LEFT JOIN exam_grades g ON g.code = c.code
    GROUP BY s.id_number
    ORDER BY s.name
  `).all().map((student) => ({
    ...student,
    track: splitTrackValues(student.track).join(' / '),
  }));
  const byExam = db.prepare(`
    SELECT e.id, e.name,
      (SELECT COUNT(*) FROM exam_codes c WHERE c.exam_id = e.id) AS codes_count,
      (SELECT COUNT(*) FROM exam_codes c JOIN exam_grades g ON g.code = c.code WHERE c.exam_id = e.id) AS graded_count,
      (SELECT ROUND(AVG(g.grade),1) FROM exam_codes c JOIN exam_grades g ON g.code = c.code WHERE c.exam_id = e.id) AS avg_grade
    FROM exams e ORDER BY e.created_at DESC
  `).all();
  res.json({ byStudent, byExam });
});

// כל המבחנים והציונים של תלמידה אחת (להצגה בדף התלמידה)
app.get('/api/students/:id_number/exams', (req, res) => {
  const rows = db.prepare(`
    SELECT e.id AS exam_id, e.name AS exam_name, e.subject, e.exam_date, e.track, c.code, g.grade, g.graded_at
    FROM exam_codes c
    JOIN exams e ON e.id = c.exam_id
    LEFT JOIN exam_grades g ON g.code = c.code
    WHERE c.id_number = ?
    ORDER BY e.created_at DESC
  `).all(req.params.id_number);
  res.json(rows);
});

// רישום/עדכון ציון ידני לתלמידה לפי id_number + exam_id (ללא צורך בברקוד).
// אם לתלמידה אין עדיין קוד למבחן — הוא נוצר, כך שאפשר להוסיף ציון גם למבחן ישן.
// ההרשאה נבדקת במסנן הכללי: "עדכון ציונים"
app.put('/api/students/:id_number/exams/:exam_id/grade', (req, res) => {
  try {
    const result = examGrades.saveStudentGrade(Number(req.params.exam_id), req.params.id_number, req.body?.grade, req.user?.id);
    logActivity(req.user.id, result.grade == null ? 'נמחק ציון' : 'עודכן ציון', 'student', req.params.id_number,
      `${result.exam.name}: ${result.grade == null ? 'ללא ציון' : result.grade}`);
    res.json({ success: true, grade: result.grade });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.status ? error.message : 'שגיאה בשמירת הציון' });
  }
});

// הזנת ציונים ידנית לכל הנבחנות במבחן (למבחנים שהודפסו בלי ברקוד).
// גוף הבקשה: { grades: [{ id_number, grade }] } — ציון ריק מוחק ציון קיים. הכל או כלום.
app.put('/api/exams/:id/grades', (req, res) => {
  try {
    const { exam, saved, cleared } = examGrades.saveExamGrades(Number(req.params.id), req.body?.grades, req.user?.id);
    logActivity(req.user.id, 'הוזנו ציונים ידנית', 'exam', exam.id,
      `${exam.name}: ${saved} ציונים נשמרו${cleared ? `, ${cleared} נמחקו` : ''}`);
    res.json({ success: true, saved, cleared });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.status ? error.message : 'שגיאה בשמירת הציונים', invalid: error.invalid });
  }
});

// ?? Attendance / Schedule ?????????????????????????????????????

// Migration: add parallel and class_name columns to students
const studentColsCheck = db.prepare('PRAGMA table_info(students)').all().map(c => c.name);
if (!studentColsCheck.includes('parallel')) db.exec("ALTER TABLE students ADD COLUMN parallel TEXT");
if (!studentColsCheck.includes('class_name')) db.exec("ALTER TABLE students ADD COLUMN class_name TEXT");

db.exec(`
  UPDATE students
  SET
    year = CASE
      WHEN TRIM(COALESCE(year, '')) = '' THEN
        CASE
          WHEN TRIM(COALESCE(json_extract(extra_data, '$.כיתה'), '')) <> '' THEN json_extract(extra_data, '$.כיתה')
          WHEN TRIM(COALESCE(json_extract(extra_data, '$.class'), '')) <> '' THEN json_extract(extra_data, '$.class')
          ELSE year
        END
      ELSE year
    END,
    parallel = CASE
      WHEN TRIM(COALESCE(parallel, '')) = '' THEN
        CASE
          WHEN TRIM(COALESCE(json_extract(extra_data, '$.מקבילה'), '')) <> '' THEN json_extract(extra_data, '$.מקבילה')
          WHEN TRIM(COALESCE(json_extract(extra_data, '$.parallel'), '')) <> '' THEN json_extract(extra_data, '$.parallel')
          WHEN TRIM(COALESCE(json_extract(extra_data, '$.כיתה'), '')) <> '' THEN json_extract(extra_data, '$.כיתה')
          ELSE parallel
        END
      ELSE parallel
    END,
    class_name = CASE
      WHEN TRIM(COALESCE(year, '')) <> '' OR TRIM(COALESCE(parallel, '')) <> '' THEN (TRIM(COALESCE(year, '')) || TRIM(COALESCE(parallel, '')))
      ELSE class_name
    END
  WHERE TRIM(COALESCE(year, '')) = '' OR TRIM(COALESCE(parallel, '')) = '' OR TRIM(COALESCE(class_name, '')) = '';
`);

// Teachers table
db.exec(`
  CREATE TABLE IF NOT EXISTS teachers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    subject TEXT,
    specialization TEXT,
    phone TEXT,
    email TEXT,
    id_number TEXT,
    teacher_code TEXT,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);
const teacherColumnNames = db.prepare('PRAGMA table_info(teachers)').all().map(column => column.name);
if (!teacherColumnNames.includes('specialization')) {
  db.exec('ALTER TABLE teachers ADD COLUMN specialization TEXT');
}
if (!teacherColumnNames.includes('id_number')) db.exec('ALTER TABLE teachers ADD COLUMN id_number TEXT');
if (!teacherColumnNames.includes('teacher_code')) db.exec('ALTER TABLE teachers ADD COLUMN teacher_code TEXT');

// Schedule slots: one row per scheduled class lesson
// day_of_week: 0=ראשון, 1=שני, 2=שלישי, 3=רביעי, 4=חמישי
db.exec(`
  CREATE TABLE IF NOT EXISTS schedule_slots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    class_year TEXT NOT NULL,
    class_parallel TEXT NOT NULL,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 4),
    start_time TEXT NOT NULL,
    end_time TEXT,
    subject TEXT,
    week_start TEXT NOT NULL,
    series_id TEXT,
    change_scope TEXT,
    change_category TEXT,
    change_reason TEXT,
    change_from_teacher_id INTEGER,
    change_from_teacher_name TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS schedule_slots_week_idx ON schedule_slots(week_start);
  CREATE INDEX IF NOT EXISTS schedule_slots_teacher_idx ON schedule_slots(teacher_id);
`);

const scheduleUniqueIndexes = db.prepare('PRAGMA index_list(schedule_slots)').all()
  .filter(index => index.unique)
  .map(index => db.prepare(`PRAGMA index_info("${index.name.replace(/"/g, '""')}")`).all().map(column => column.name));
const hasLegacyScheduleUnique = scheduleUniqueIndexes.some(columns =>
  columns.join(',') === 'teacher_id,class_year,class_parallel,day_of_week,week_start'
);
if (hasLegacyScheduleUnique) {
  db.exec(`
    PRAGMA foreign_keys=OFF;
    BEGIN;
    CREATE TABLE schedule_slots_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      class_year TEXT NOT NULL,
      class_parallel TEXT NOT NULL,
      day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 4),
      start_time TEXT NOT NULL,
      end_time TEXT,
      subject TEXT,
      week_start TEXT NOT NULL,
      series_id TEXT,
      change_scope TEXT,
      change_category TEXT,
      change_reason TEXT,
      change_from_teacher_id INTEGER,
      change_from_teacher_name TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    INSERT INTO schedule_slots_new
      (id, teacher_id, class_year, class_parallel, day_of_week, start_time, end_time, subject, week_start, created_at)
      SELECT id, teacher_id, class_year, class_parallel, day_of_week, start_time, end_time, subject, week_start, created_at
      FROM schedule_slots;
    DROP TABLE schedule_slots;
    ALTER TABLE schedule_slots_new RENAME TO schedule_slots;
    CREATE INDEX schedule_slots_week_idx ON schedule_slots(week_start);
    CREATE INDEX schedule_slots_teacher_idx ON schedule_slots(teacher_id);
    COMMIT;
    PRAGMA foreign_keys=ON;
  `);
}

const scheduleSlotColumns = db.prepare('PRAGMA table_info(schedule_slots)').all().map(column => column.name);
if (!scheduleSlotColumns.includes('series_id')) db.exec('ALTER TABLE schedule_slots ADD COLUMN series_id TEXT');
if (!scheduleSlotColumns.includes('change_scope')) db.exec('ALTER TABLE schedule_slots ADD COLUMN change_scope TEXT');
if (!scheduleSlotColumns.includes('change_category')) db.exec('ALTER TABLE schedule_slots ADD COLUMN change_category TEXT');
if (!scheduleSlotColumns.includes('change_reason')) db.exec('ALTER TABLE schedule_slots ADD COLUMN change_reason TEXT');
if (!scheduleSlotColumns.includes('change_from_teacher_id')) db.exec('ALTER TABLE schedule_slots ADD COLUMN change_from_teacher_id INTEGER');
if (!scheduleSlotColumns.includes('change_from_teacher_name')) db.exec('ALTER TABLE schedule_slots ADD COLUMN change_from_teacher_name TEXT');

initializeRoomMap(db);
initializeRoomBookings(db);
registerRoomMapRoutes(app, db);
registerRoomBookingRoutes(app, db, { ensureHolidays: ensureSchoolYearHolidays, holidayForDate: schoolHolidayForDate });

db.exec(`
  CREATE TABLE IF NOT EXISTS schedule_settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL
  );
`);
db.prepare('INSERT OR IGNORE INTO schedule_settings (setting_key, setting_value) VALUES (?, ?)')
  .run('school_year_end', '2027-08-31');

db.exec(`
  CREATE TABLE IF NOT EXISTS schedule_change_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot_id INTEGER,
    series_id TEXT,
    class_year TEXT NOT NULL,
    class_parallel TEXT NOT NULL,
    week_start TEXT NOT NULL,
    day_of_week INTEGER NOT NULL,
    subject TEXT,
    action TEXT NOT NULL CHECK (action IN ('add', 'update', 'delete')),
    change_scope TEXT NOT NULL CHECK (change_scope IN ('once', 'permanent')),
    change_category TEXT NOT NULL,
    change_reason TEXT NOT NULL,
    from_teacher_id INTEGER,
    from_teacher_name TEXT,
    to_teacher_id INTEGER,
    to_teacher_name TEXT,
    start_time TEXT,
    end_time TEXT,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS schedule_change_log_week_idx ON schedule_change_log(week_start, action);
`);

attendanceReport.ensureLettersTable(db);
ensureFamilyEventDatesTable(db);

// Attendance sessions: one per teacher-class-date event
db.exec(`
  CREATE TABLE IF NOT EXISTS attendance_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slot_id INTEGER REFERENCES schedule_slots(id) ON DELETE SET NULL,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id),
    class_year TEXT NOT NULL,
    class_parallel TEXT NOT NULL,
    lesson_date TEXT NOT NULL,
    subject TEXT,
    start_time TEXT,
    locked INTEGER NOT NULL DEFAULT 0,
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (teacher_id, class_year, class_parallel, lesson_date)
  );
  CREATE INDEX IF NOT EXISTS attendance_sessions_date_idx ON attendance_sessions(lesson_date);
`);

// Attendance records: per student per session
db.exec(`
  CREATE TABLE IF NOT EXISTS attendance_records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
    id_number TEXT NOT NULL REFERENCES students(id_number) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'present' CHECK (status IN ('present','absent','late')),
    recorded_by INTEGER REFERENCES users(id),
    recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (session_id, id_number)
  );
  CREATE INDEX IF NOT EXISTS attendance_records_session_idx ON attendance_records(session_id);
  CREATE INDEX IF NOT EXISTS attendance_records_student_idx ON attendance_records(id_number);
`);
initializeApprovedLeave(db);

// ברקודים מותאמים — מטרות נוספות שהסמינר מגדיר במסך הניהול
const { ensureCustomBarcodeTables, createCustomBarcodes } = require('./custom-barcodes');
ensureCustomBarcodeTables(db);
const customBarcodes = createCustomBarcodes(db, { today: () => todayInIsrael() });

const DAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];

// ברקוד שיעור: פורמט קומפקטי וספרתי שנסרק היטב (ראו attendance-barcode.js)
const { encodeAttendanceCode, parseAttendanceCode } = require('./attendance-barcode');

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + Number(days));
  return d.toISOString().slice(0, 10);
}

function getLastNameFromName(name = '') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : '';
}

function compareByLastName(a, b) {
  const aLast = getLastNameFromName(a.name || a);
  const bLast = getLastNameFromName(b.name || b);
  const lastNameCompare = aLast.localeCompare(bLast, 'he', { numeric: true });
  if (lastNameCompare !== 0) return lastNameCompare;
  return String(a.name || a).localeCompare(String(b.name || b), 'he', { numeric: true });
}

// ── פרטי מחשב למורות ───────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS teacher_computer_credentials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
    username TEXT,
    password TEXT,
    id_number TEXT,
    phone TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE(teacher_id)
  );
`);

// ייבוא פרטי מחשב מ-Excel
app.post('/api/teachers/import-credentials', xlsxUpload.single('file'), (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (!req.file) return res.status(400).json({ error: 'לא נשלח קובץ' });
  let workbook;
  try { workbook = XLSX.read(req.file.buffer, { type: 'buffer' }); }
  catch { return res.status(400).json({ error: 'הקובץ אינו קובץ Excel תקין' }); }

  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

  // מצא שורת כותרות (מכילה "שם משתמש" או "סיסמא")
  let headerIdx = -1;
  for (let i = 0; i < raw.length; i++) {
    const cells = raw[i].map(c => String(c).trim());
    if (cells.some(c => c.includes('שם משתמש') || c.includes('סיסמא'))) { headerIdx = i; break; }
  }
  if (headerIdx === -1) return res.status(400).json({ error: 'לא נמצאה שורת כותרות בקובץ' });

  const headers = raw[headerIdx].map(c => String(c).trim());
  const ci = name => headers.findIndex(h => h.includes(name));
  let iName = headers.findIndex(h => h === 'שם' || h.startsWith('שם ') && !h.includes('משתמש'));
  if (iName === -1) iName = headers.findIndex(h => h.includes('שם') && !h.includes('משתמש'));
  const iUser = ci('שם משתמש'), iPass = ci('סיסמא'), iId = ci('תז'), iPhone = ci('פלאפון');

  const upsert = db.prepare(`
    INSERT INTO teacher_computer_credentials (teacher_id, username, password, id_number, phone, updated_at)
    VALUES (?, ?, ?, ?, ?, datetime('now'))
    ON CONFLICT(teacher_id) DO UPDATE SET
      username=excluded.username, password=excluded.password,
      id_number=excluded.id_number, phone=excluded.phone, updated_at=datetime('now')
  `);

  const allTeachers = db.prepare('SELECT id, name FROM teachers').all();
  let imported = 0, skipped = 0;
  for (let i = headerIdx + 1; i < raw.length; i++) {
    const r = raw[i];
    const nameVal = String(r[iName] ?? '').trim();
    if (!nameVal || nameVal.endsWith(':')) continue; // שורת מחלקה או ריקה
    const username = iUser >= 0 ? String(r[iUser] ?? '').trim() : null;
    const password = iPass >= 0 ? String(r[iPass] ?? '').trim() : null;
    const idNumber = iId   >= 0 ? String(r[iId]   ?? '').trim() : null;
    const phone    = iPhone >= 0 ? String(r[iPhone] ?? '').trim() : null;
    if (!username && !password) continue; // אין מידע שימושי

    // התאמה לפי שם (fuzzy — מכיל את השם)
    const key = s => String(s).replace(/["'״׳.,]/g, ' ').split(/\s+/).filter(Boolean).sort().join(' ');
    const wanted = key(nameVal);
    const teacher = allTeachers.find(t => key(t.name) === wanted)
      || db.prepare("SELECT id FROM teachers WHERE name LIKE ? LIMIT 1").get(`%${nameVal}%`);
    if (!teacher) { skipped++; continue; }
    upsert.run(teacher.id, username || null, password || null, idNumber || null, phone || null);
    imported++;
  }
  res.json({ imported, skipped });
});

// קבלת פרטי מחשב למורה
app.get('/api/teachers/:id/credentials', (req, res) => {
  const row = db.prepare('SELECT * FROM teacher_computer_credentials WHERE teacher_id = ?').get(req.params.id);
  res.json(row || null);
});

// עדכון פרטי מחשב למורה (ריק לגמרי = מחיקה)
app.put('/api/teachers/:id/credentials', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const teacher = db.prepare('SELECT id FROM teachers WHERE id = ?').get(req.params.id);
  if (!teacher) return res.status(404).json({ error: 'מורה לא נמצאה' });
  const clean = v => String(v ?? '').trim() || null;
  const username = clean(req.body?.username);
  const password = clean(req.body?.password);
  const idNumber = clean(req.body?.id_number);
  if (!username && !password && !idNumber) {
    db.prepare('DELETE FROM teacher_computer_credentials WHERE teacher_id = ?').run(teacher.id);
    return res.json(null);
  }
  db.prepare(`
    INSERT INTO teacher_computer_credentials (teacher_id, username, password, id_number, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(teacher_id) DO UPDATE SET
      username=excluded.username, password=excluded.password,
      id_number=excluded.id_number, updated_at=datetime('now')
  `).run(teacher.id, username, password, idNumber);
  res.json(db.prepare('SELECT * FROM teacher_computer_credentials WHERE teacher_id = ?').get(teacher.id));
});

// ── Teachers CRUD ──────────────────────────────────────────────
registerTeacherSpecializationRoutes(app, db);
app.get('/api/teachers', (req, res) => {
  const q = String(req.query.q || '').trim();
  const sql = q
    ? 'SELECT * FROM teachers WHERE name LIKE ? OR subject LIKE ? ORDER BY name LIMIT 20'
    : 'SELECT * FROM teachers ORDER BY name';
  const params = q ? [`%${q}%`, `%${q}%`] : [];
  const teachers = db.prepare(sql).all(...params);
  res.json(teachers);
});

// ייצוא רשימת מורות לאקסל — חייב להיות לפני /:id
app.get('/api/teachers/export', (req, res) => {
  const XLSX = require('xlsx');
  const teachers = db.prepare('SELECT name, id_number, teacher_code, subject, phone, email, active FROM teachers ORDER BY name').all();
  const rows = teachers.map(t => ({
    'שם': t.name,
    'ת.ז.': t.id_number || '',
    'קוד מורה': t.teacher_code || '',
    'מקצוע': t.subject || '',
    'טלפון': t.phone || '',
    'אימייל': t.email || '',
    'פעיל': t.active ? 'כן' : 'לא',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [{ wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 16 }, { wch: 26 }, { wch: 8 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'מורות');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="teachers.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.get('/api/teachers/:id', (req, res) => {
  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(req.params.id);
  if (!teacher) return res.status(404).json({ error: 'מורה לא נמצאה' });
  res.json(teacher);
});

function getTeacherUpcomingLessons(teacherId, today, weekStart) {
  const classLessons = db.prepare(`
    SELECT s.*, t.name AS teacher_name, t.subject AS teacher_subject,
      b.room_number, r.name AS room_name
    FROM schedule_slots s
    JOIN teachers t ON t.id = s.teacher_id
    LEFT JOIN room_lesson_bookings b ON b.slot_id = s.id
    LEFT JOIN rooms r ON r.number = b.room_number
    WHERE s.teacher_id = ?
      AND s.week_start >= ?
      AND s.week_start <= ?
    ORDER BY s.week_start, s.day_of_week, s.start_time
  `).all(teacherId, weekStart, addDays(weekStart, 7)).filter(slot =>
    !schoolHolidayForDate(addDays(slot.week_start, Number(slot.day_of_week)))
  );
  const trackSlots = db.prepare(`
    SELECT s.*, tr.name AS track_name, t.subject AS teacher_subject, r.name AS room_name
    FROM track_schedule_slots s
    JOIN tracks tr ON tr.id = s.track_id
    JOIN teachers t ON t.id = s.teacher_id
    LEFT JOIN rooms r ON r.number = s.room_number
    WHERE s.teacher_id = ?
    ORDER BY s.day_of_week, s.start_time
  `).all(teacherId);
  const trackLessons = collectTeacherTrackOccurrences(trackSlots, weekStart, date =>
    Boolean(schoolHolidayForDate(date))
  );
  return collectTeacherUpcomingLessons([...classLessons, ...trackLessons], today);
}

app.get('/api/teachers/profile', async (req, res) => {
  await ensureSchoolYearHolidays();
  const teacher = db.prepare('SELECT * FROM teachers ORDER BY id LIMIT 1').get();
  if (!teacher) return res.status(404).json({ error: 'מורה לא נמצאה' });

  const today = new Date().toISOString().slice(0, 10);
  const weekStart = getWeekStart(today);
  res.json({ teacher, lessons: getTeacherUpcomingLessons(teacher.id, today, weekStart), week_start: weekStart });
});

app.get('/api/teachers/:id/profile', async (req, res) => {
  await ensureSchoolYearHolidays();
  const teacher = db.prepare('SELECT * FROM teachers WHERE id = ?').get(req.params.id);
  if (!teacher) return res.status(404).json({ error: 'מורה לא נמצאה' });

  const today = new Date().toISOString().slice(0, 10);
  const weekStart = getWeekStart(today);
  res.json({ teacher, lessons: getTeacherUpcomingLessons(teacher.id, today, weekStart), week_start: weekStart });
});

app.post('/api/teachers', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'שם המורה הוא שדה חובה' });
  const subject = String(req.body?.subject || '').trim() || null;
  const checkedSpecialization = validateSpecializationInput(db, req.body?.specialization);
  if (checkedSpecialization.error) return res.status(400).json({ error: checkedSpecialization.error });
  const specialization = checkedSpecialization.value;
  const phone = String(req.body?.phone || '').trim() || null;
  const email = String(req.body?.email || '').trim() || null;

  // ת.ז. אוטומטי — מספר רץ מ-900001 כדי לא להתנגש עם ת.ז. אמיתיות
  const autoIdRow = db.prepare("SELECT MAX(CAST(id_number AS INTEGER)) AS mx FROM teachers WHERE id_number GLOB '[0-9]*'").get();
  const autoId = String(Math.max(900001, (autoIdRow?.mx || 900000) + 1));

  // סיסמה אוטומטית — 8 תווים קריאים
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const autoCode = Array.from({ length: 8 }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');

  try {
    const result = db.prepare('INSERT INTO teachers (name, subject, specialization, phone, email, id_number, teacher_code) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(name, subject, specialization, phone, email, autoId, autoCode);
    res.json({ id: result.lastInsertRowid, name, subject, specialization, phone, email, id_number: autoId, teacher_code: autoCode });
  } catch {
    res.status(400).json({ error: 'מורה עם שם זה כבר קיימת' });
  }
});

app.put('/api/teachers/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const name = String(req.body?.name || '').trim();
  if (!name) return res.status(400).json({ error: 'שם המורה הוא שדה חובה' });
  const subject = String(req.body?.subject || '').trim() || null;
  const current = db.prepare('SELECT specialization FROM teachers WHERE id = ?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'מורה לא נמצאה' });
  const checkedSpecialization = validateSpecializationInput(db, req.body?.specialization, current.specialization);
  if (checkedSpecialization.error) return res.status(400).json({ error: checkedSpecialization.error });
  const specialization = checkedSpecialization.value;
  const phone = String(req.body?.phone || '').trim() || null;
  const email = String(req.body?.email || '').trim() || null;
  const idNumber = String(req.body?.id_number || '').trim() || null;
  const teacherCode = String(req.body?.teacher_code || '').trim() || null;
  const result = db.prepare('UPDATE teachers SET name=?, subject=?, specialization=?, phone=?, email=?, id_number=?, teacher_code=?, active=? WHERE id=?')
    .run(name, subject, specialization, phone, email, idNumber, teacherCode, req.body?.active ?? 1, req.params.id);
  if (!result.changes) return res.status(404).json({ error: 'מורה לא נמצאה' });
  res.json({ success: true });
});

app.delete('/api/teachers', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (req.body?.confirmation !== 'מחיקת כל המורות') {
    return res.status(400).json({ error: 'יש לאשר במפורש את המחיקה' });
  }
  try {
    const tx = db.transaction(() => {
      const attendanceSessionIds = db.prepare('SELECT id FROM attendance_sessions WHERE teacher_id IN (SELECT id FROM teachers)').all().map(r => r.id);
      if (attendanceSessionIds.length) {
        const placeholders = attendanceSessionIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM attendance_records WHERE session_id IN (${placeholders})`).run(...attendanceSessionIds);
      }

      db.prepare('DELETE FROM attendance_sessions WHERE teacher_id IN (SELECT id FROM teachers)').run();
      db.prepare('DELETE FROM schedule_slots WHERE teacher_id IN (SELECT id FROM teachers)').run();

      const result = db.prepare('DELETE FROM teachers').run();
      return { deleted: result.changes };
    });

    const result = tx();
    logActivity(req.user.id, 'מחיקת כל המורות', 'teacher', 'all', `deleted=${result.deleted}`);
    res.json({ success: true, deleted: result.deleted });
  } catch (e) {
    res.status(400).json({ error: 'לא ניתן למחוק את כל המורות: ' + (e instanceof Error ? e.message : String(e)) });
  }
});

app.delete('/api/teachers/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const teacher = db.prepare('SELECT id FROM teachers WHERE id=?').get(req.params.id);
  if (!teacher) return res.status(404).json({ error: 'מורה לא נמצאה' });
  try {
    const tx = db.transaction(() => {
      const attendanceSessionIds = db.prepare('SELECT id FROM attendance_sessions WHERE teacher_id = ?').all(req.params.id).map(r => r.id);
      if (attendanceSessionIds.length) {
        const placeholders = attendanceSessionIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM attendance_records WHERE session_id IN (${placeholders})`).run(...attendanceSessionIds);
      }

      db.prepare('DELETE FROM attendance_sessions WHERE teacher_id = ?').run(req.params.id);
      db.prepare('DELETE FROM schedule_slots WHERE teacher_id = ?').run(req.params.id);
      const result = db.prepare('DELETE FROM teachers WHERE id=?').run(req.params.id);
      return result.changes;
    });

    const changes = tx();
    if (changes) logActivity(req.user.id, 'מחיקת מורה', 'teacher', req.params.id, 'deleted');
    res.json({ success: true });
  } catch (e) {
    res.status(400).json({ error: 'לא ניתן למחוק מורה: ' + (e instanceof Error ? e.message : String(e)) });
  }
});

// ?? Day structure (lesson periods and breaks) ??????????????????
db.exec(`
  CREATE TABLE IF NOT EXISTS lesson_periods (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    is_break INTEGER NOT NULL DEFAULT 0
  );
`);
initializeTrackSchedule(db);
registerTrackScheduleRoutes(app, db, {
  getSchoolYearEnd,
  todayInIsrael,
  holidayForDate: schoolHolidayForDate,
  ensureHolidays: ensureSchoolYearHolidays,
  getRoomDefault
});
registerTrackScheduleImportRoutes(app, db, { upload: xlsxUpload });
registerStudentFeeRoutes(app, db, { logActivity, paymentService: payments });
registerKioskRoutes(app, db, { sendNotification, encodeExamCode, paymentService: payments });

// ── הדפסת מערכות (לפי מורה / חדר / יום) ושליחה למורות במייל ──
function printWeekFromQuery(value) {
  const date = value === undefined || value === '' ? todayInIsrael() : String(value);
  return isValidPrintDate(date) ? schedulePrintWeekStart(date) : null;
}

app.get('/api/schedule/print-data', (req, res) => {
  const weekStart = printWeekFromQuery(req.query.week);
  if (!weekStart) return res.status(400).json({ error: 'תאריך לא תקין' });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ ...buildPrintData(db, weekStart, { classLabel: buildClassName }), email_configured: Boolean(smtpConfigFromEnv()) });
});

// לוח רוחבי: כל מה שקורה בסמינר ביום אחד
app.get('/api/schedule/day-board', async (req, res) => {
  const date = req.query.date === undefined || req.query.date === '' ? todayInIsrael() : String(req.query.date);
  if (!isValidPrintDate(date)) return res.status(400).json({ error: 'תאריך לא תקין' });
  try {
    await ensureSchoolYearHolidays();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ...buildDayBoard(db, date, { classLabel: buildClassName }), today: todayInIsrael() });
  } catch (error) {
    console.error('Day board error:', error);
    res.status(500).json({ error: 'שגיאה בטעינת הלוח הרוחבי' });
  }
});

app.post('/api/schedule/email-teachers', async (req, res) => {
  const config = smtpConfigFromEnv();
  if (!config) {
    return res.status(503).json({ error: 'שליחת מיילים לא הוגדרה בשרת. יש להגדיר את משתני הסביבה SMTP_HOST, SMTP_USER, SMTP_PASS ו-SMTP_FROM.' });
  }
  const weekStart = printWeekFromQuery(req.body?.week);
  if (!weekStart) return res.status(400).json({ error: 'תאריך לא תקין' });
  let teacherIds = null;
  if (req.body?.teacher_ids !== undefined) {
    if (!Array.isArray(req.body.teacher_ids) || req.body.teacher_ids.length > 1000 ||
        !req.body.teacher_ids.every(id => Number.isSafeInteger(id) && id > 0)) {
      return res.status(400).json({ error: 'רשימת המורות אינה תקינה' });
    }
    teacherIds = req.body.teacher_ids;
  }
  const nodemailer = require('nodemailer');
  const transport = nodemailer.createTransport({ host: config.host, port: config.port, secure: config.secure, auth: config.auth });
  try {
    const result = await emailTeacherSchedules({ db, weekStart, teacherIds, transport, from: config.from, classLabel: buildClassName });
    logActivity(req.user.id, 'שלחה מערכות למורות', 'schedule', weekStart, `נשלחו ${result.sent.length}, נכשלו ${result.failed.length}`);
    res.json({ week_start: weekStart, ...result });
  } finally {
    transport.close?.();
  }
});

// Seed default lesson periods if the table is empty
{
  const count = db.prepare('SELECT COUNT(*) AS c FROM lesson_periods').get();
  if (count.c === 0) {
    const insertPeriod = db.prepare('INSERT INTO lesson_periods (name, start_time, end_time, is_break) VALUES (?, ?, ?, ?)');
    const seedPeriods = db.transaction(() => {
      insertPeriod.run('שיעור ראשון',     '08:30', '09:50', 0);
      insertPeriod.run('שיעור שני',       '09:45', '10:35', 0);
      insertPeriod.run('הפסקת אוכל',      '10:35', '10:55', 1);
      insertPeriod.run('שיעור שלישי',     '10:55', '11:40', 0);
      insertPeriod.run('שיעור רביעי',     '11:40', '12:20', 0);
      insertPeriod.run('הפסקה',           '12:20', '12:30', 1);
      insertPeriod.run('שיעור חמישי',     '12:30', '13:15', 0);
      insertPeriod.run('הפסקת מנחה',      '13:15', '13:30', 1);
      insertPeriod.run('שיעור שישי',      '13:30', '14:10', 0);
      insertPeriod.run('שיעור שביעי',     '14:10', '14:50', 0);
      insertPeriod.run('שיעור שמיני',     '14:50', '15:30', 0);
    });
    seedPeriods();
  }
}

function readPeriodBody(body = {}) {
  const name = String(body.name || '').trim();
  const start = String(body.start_time || '').trim();
  const end = String(body.end_time || '').trim();
  const timeRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!name) return { error: 'יש להזין שם לשיעור/הפסקה' };
  if (!timeRe.test(start) || !timeRe.test(end)) return { error: 'שעות לא תקינות' };
  if (end <= start) return { error: 'שעת הסיום חייבת להיות אחרי שעת ההתחלה' };
  return { value: [name, start, end, body.is_break ? 1 : 0] };
}

app.get('/api/schedule/periods', (req, res) => {
  res.json(db.prepare('SELECT * FROM lesson_periods ORDER BY start_time, id').all());
});

app.post('/api/schedule/periods', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const { value, error } = readPeriodBody(req.body);
  if (error) return res.status(400).json({ error });
  const r = db.prepare('INSERT INTO lesson_periods (name, start_time, end_time, is_break) VALUES (?, ?, ?, ?)').run(...value);
  res.json({ id: r.lastInsertRowid });
});

app.put('/api/schedule/periods/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const { value, error } = readPeriodBody(req.body);
  if (error) return res.status(400).json({ error });
  const r = db.prepare('UPDATE lesson_periods SET name=?, start_time=?, end_time=?, is_break=? WHERE id=?').run(...value, req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'לא נמצא' });
  res.json({ success: true });
});

app.delete('/api/schedule/periods/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  db.prepare('DELETE FROM lesson_periods WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

// ?? Schedule Slots CRUD ????????????????????????????????????????
app.get('/api/schedule/kodesh-availability', (req, res) => {
  res.json({ kodesh: KODESH_CUTOFFS, instruction: INSTRUCTION_WINDOWS });
});

app.get('/api/attendance/family-leave-settings', (req, res) => {
  res.json(getFamilyLeaveSettings(db));
});

app.put('/api/attendance/family-leave-settings', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  try {
    const settings = saveFamilyLeaveSettings(db, req.body);
    logActivity(req.user.id, 'עודכנו הגדרות חופשה לחתונה ואירוסין', 'settings', 'family_event_leave');
    res.json(settings);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.get('/api/schedule/school-year-end', (req, res) => {
  res.json({ through_date: getSchoolYearEnd() });
});

app.put('/api/schedule/school-year-end', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const throughDate = String(req.body?.through_date || '');
  const parsedDate = new Date(`${throughDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(throughDate) || Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== throughDate) {
    return res.status(400).json({ error: 'יש לבחור תאריך סיום תקין' });
  }
  if (throughDate < todayInIsrael()) return res.status(400).json({ error: 'תאריך הסיום צריך להיות היום או בעתיד' });
  db.prepare(`
    INSERT INTO schedule_settings (setting_key, setting_value) VALUES ('school_year_end', ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
  `).run(throughDate);
  res.json({ through_date: throughDate });
});

app.get('/api/schedule', async (req, res) => {
  try {
    await ensureSchoolYearHolidays();
    const { week } = req.query;
    const weekStart = week || getWeekStart(new Date().toISOString().split('T')[0]);
    const slots = db.prepare(`
      SELECT s.*, t.name AS teacher_name, t.subject AS teacher_subject,
        b.room_number, r.name AS room_name
      FROM schedule_slots s
      JOIN teachers t ON t.id = s.teacher_id
      LEFT JOIN room_lesson_bookings b ON b.slot_id = s.id
      LEFT JOIN rooms r ON r.number = b.room_number
      WHERE s.week_start = ?
      ORDER BY s.class_year, s.class_parallel, s.day_of_week, s.start_time
    `).all(weekStart).filter(slot =>
      !schoolHolidayForDate(addDays(weekStart, Number(slot.day_of_week)))
    );
    const events = db.prepare(`
      SELECT id, title, event_date, category, all_day, start_time, end_time, class_scope, class_year, class_parallel,
        is_school_holiday
      FROM calendar_events
      WHERE event_date >= ? AND event_date <= ?
    `).all(weekStart, addDays(weekStart, 4));
    res.json({ week_start: weekStart, slots, events });
  } catch (error) {
    console.error('Schedule GET error:', error);
    return res.status(500).json({ error: 'שגיאה בטעינת מערכת השעות' });
  }
});

function validateConfiguredKodeshSlot(slot) {
  const availability = validateKodeshSlot(slot);
  if (!availability.valid) return availability;

  const period = db.prepare(`
    SELECT 1 FROM lesson_periods
    WHERE is_break = 0 AND start_time = ? AND end_time = ?
  `).get(slot.start_time, slot.end_time);
  if (!period) {
    return { valid: false, error: 'יש לבחור שיעור מתוך שעות מערכת השעות' };
  }
  return availability;
}

function findTeacherClassDayConflict({ teacher_id, class_year, class_parallel, day_of_week, week_start, excludeId = 0 }) {
  return db.prepare(`
    SELECT 1 FROM schedule_slots
    WHERE week_start = ? AND teacher_id = ? AND class_year = ? AND class_parallel = ?
      AND day_of_week = ? AND id != ?
  `).get(week_start, Number(teacher_id), String(class_year), String(class_parallel), Number(day_of_week), Number(excludeId));
}

function scheduleConflictConfirmation(conflicts) {
  const messages = [];
  if (conflicts.has('sameClassDay')) messages.push('למורה כבר מופיע שיעור בכיתה זו היום');
  if (conflicts.has('teacher')) messages.push('השיעור כבר מופיע בכיתה אחרת באותה ש  עה');
  return {
    confirmationRequired: true,
    conflicts: Array.from(conflicts),
    message: `${messages.join(' וגם ')}. האם את בטוחה שברצונך לשמור?`
  };
}

function scheduleChangeInput(body) {
  const change = {
    scope: body?.change_scope,
    category: body?.change_category,
    reason: String(body?.change_reason || '').trim()
  };
  return { ...change, error: validateScheduleChange(change) };
}

function getSchoolYearEnd() {
  return db.prepare('SELECT setting_value FROM schedule_settings WHERE setting_key = ?')
    .get('school_year_end')?.setting_value || '2027-08-31';
}

async function ensureSchoolYearHolidays() {
  const throughDate = getSchoolYearEnd();
  const startDate = `${Number(throughDate.slice(0, 4)) - 1}-09-01`;
  const range = `${startDate}:${throughDate}`;
  if (generatedHolidayRange === range) return;
  await addIsraeliHolidays(db, startDate, throughDate);
  generatedHolidayRange = range;
}

function schoolHolidayForDate(date) {
  return getSchoolHoliday(db, date);
}

function todayInIsrael() {
  const dateParts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date()).reduce((parts, part) => {
    if (part.type !== 'literal') parts[part.type] = part.value;
    return parts;
  }, {});
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function currentScheduleWeek() {
  return getWeekStart(todayInIsrael());
}

function weeksForScheduleChange(weekStart, dayOfWeek, scope) {
  return scheduleOccurrenceWeeks({
    startWeek: weekStart,
    dayOfWeek,
    scope,
    currentWeek: currentScheduleWeek(),
    throughDate: getSchoolYearEnd()
  });
}

function teacherName(teacherId) {
  if (!teacherId) return null;
  return db.prepare('SELECT name FROM teachers WHERE id = ?').get(teacherId)?.name || null;
}

function recordScheduleChange({ slot, action, change, fromTeacherId, toTeacherId, userId }) {
  db.prepare(`
    INSERT INTO schedule_change_log (
      slot_id, series_id, class_year, class_parallel, week_start, day_of_week, subject,
      action, change_scope, change_category, change_reason,
      from_teacher_id, from_teacher_name, to_teacher_id, to_teacher_name,
      start_time, end_time, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    slot.id || null, slot.series_id || null, slot.class_year, slot.class_parallel,
    slot.week_start, slot.day_of_week, slot.subject || null, action, change.scope,
    change.category, change.reason, fromTeacherId || null, teacherName(fromTeacherId),
    toTeacherId || null, teacherName(toTeacherId), slot.start_time || null,
    slot.end_time || null, userId || null
  );
}

app.post('/api/schedule', async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
      return res.status(403).json({ error: 'הרשאה נדרשת' });
    }
    await ensureSchoolYearHolidays();
    const { teacher_id, day_of_week, start_time, end_time, subject, week_start, room_number, allow_conflicts } = req.body || {};
    const classes = Array.isArray(req.body?.classes) ? req.body.classes : [{
      class_year: req.body?.class_year,
      class_parallel: req.body?.class_parallel,
      ...(Object.prototype.hasOwnProperty.call(req.body || {}, 'room_number') ? { room_number } : {})
    }];
    if (!teacher_id || day_of_week == null || !start_time || !week_start ||
        !classes.length || classes.some(c => !c?.class_year || !c?.class_parallel)) {
      return res.status(400).json({ error: 'שדות חסרים: מורה, כיתה, יום, שעה, שבוע' });
    }
  const changeScope = req.body?.change_scope;
  if (!['once', 'permanent'].includes(changeScope)) {
    return res.status(400).json({ error: 'יש לבחור אם השיעור הוא רק לשבוע זה או קבוע' });
  }
  if (changeScope === 'permanent' && week_start < currentScheduleWeek()) {
    return res.status(400).json({ error: 'הוספה קבועה מתחילה מהשבוע הנוכחי או משבוע עתידי' });
  }
  if (changeScope === 'permanent' && addDays(week_start, Number(day_of_week)) > getSchoolYearEnd()) {
    return res.status(400).json({ error: 'תאריך ההתחלה מאוחר מסוף שנת הלימודים' });
  }
  const weeks = weeksForScheduleChange(week_start, day_of_week, changeScope);
  const classKeys = classes.map(c => `${String(c.class_year)}_${String(c.class_parallel)}`);
  if (new Set(classKeys).size !== classKeys.length) {
    return res.status(400).json({ error: 'כיתה נבחרה יותר מפעם אחת' });
  }
  const scheduledClasses = [];
  for (const classInfo of classes) {
    const rawRoomNumber = Object.prototype.hasOwnProperty.call(classInfo, 'room_number')
      ? classInfo.room_number
      : getRoomDefault({ kind: 'class', classYear: String(classInfo.class_year), classParallel: String(classInfo.class_parallel) });
    const selectedRoom = rawRoomNumber == null || rawRoomNumber === '' ? null : String(rawRoomNumber).trim();
    if (selectedRoom && !db.prepare('SELECT 1 FROM rooms WHERE number = ? AND usable = 1').get(selectedRoom)) {
      return res.status(400).json({ error: `החדר שנבחר לכיתה ${classInfo.class_year}${classInfo.class_parallel} אינו זמין לשיבוץ` });
    }
    scheduledClasses.push({ ...classInfo, room_number: selectedRoom });
  }
  const conflicts = new Set();
  for (const classInfo of scheduledClasses) {
    for (const targetWeek of weeks) {
      const lessonDate = addDays(targetWeek, Number(day_of_week));
      const schoolHoliday = schoolHolidayForDate(lessonDate);
      if (schoolHoliday) {
        if (changeScope === 'once') {
          return res.status(409).json({ error: `אין לימודים בחג ${schoolHoliday.title}` });
        }
        continue;
      }
      const eventConflict = db.prepare(`
        SELECT * FROM calendar_events
        WHERE event_date = ? AND source_sheet = 'ידני' AND class_scope != 'none'
      `).all(lessonDate).find(event => calendarEventAffectsLesson(
        event, lessonDate, String(classInfo.class_year), String(classInfo.class_parallel), start_time, end_time
      ));
      if (eventConflict) return res.status(409).json({ error: `לא ניתן להוסיף שיעור בזמן האירוע "${eventConflict.title}"` });

      const availability = validateConfiguredKodeshSlot({ class_year: classInfo.class_year, day_of_week, start_time, end_time });
      if (!availability.valid) return res.status(400).json({ error: availability.error });
      if (findClassTimeConflict(db, {
        class_year: classInfo.class_year, class_parallel: classInfo.class_parallel,
        day_of_week, start_time, end_time, week_start: targetWeek
      })) {
        return res.status(409).json({ error: `כבר קיים שיעור לכיתה ${classInfo.class_year}${classInfo.class_parallel} בשעה זו בשבוע ${targetWeek}` });
      }
      if (findTeacherClassDayConflict({
        teacher_id, class_year: classInfo.class_year, class_parallel: classInfo.class_parallel,
        day_of_week, week_start: targetWeek
      })) conflicts.add('sameClassDay');
      const teacherConflicts = findTeacherTimeConflicts(db, { teacher_id, day_of_week, start_time, end_time, week_start: targetWeek });
      if (teacherConflicts.some(teacherConflict =>
        String(teacherConflict.class_year) !== String(classInfo.class_year) ||
        String(teacherConflict.class_parallel) !== String(classInfo.class_parallel)
      )) conflicts.add('teacher');
    }
  }
  if (conflicts.size && allow_conflicts !== true) {
    return res.status(409).json(scheduleConflictConfirmation(conflicts));
  }

  try {
    const insertSlot = db.prepare(`
      INSERT INTO schedule_slots (
        teacher_id, class_year, class_parallel, day_of_week, start_time, end_time, subject, week_start,
        series_id, change_scope, change_category, change_reason, change_from_teacher_id, change_from_teacher_name
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertAll = db.transaction(() => {
      const ids = [];
      for (const classInfo of scheduledClasses) {
        const seriesId = randomBytes(12).toString('hex');
        for (const targetWeek of weeks) {
          const result = insertSlot.run(
            teacher_id, String(classInfo.class_year), String(classInfo.class_parallel), Number(day_of_week),
            start_time, end_time || null, subject || null, targetWeek, seriesId,
            null, null, null, null, null
          );
          if (classInfo.room_number) {
            assignLesson(db, {
              id: Number(result.lastInsertRowid), week_start: targetWeek,
              day_of_week: Number(day_of_week), start_time, end_time
            }, classInfo.room_number);
          }
          ids.push(result.lastInsertRowid);
        }
      }
      return ids;
    });
    const ids = insertAll();
    res.json({ ids, count: ids.length, weeks: weeks.length });
  } catch {
    res.status(409).json({ error: 'שמירת השיעור נכשלה: החדר תפוס או שעות השיעור אינן תקינות' });
  }
  } catch (error) {
    console.error('Schedule creation failed:', error);
    res.status(500).json({ error: 'שמירת השיעור נכשלה' });
  }
});

/**
 * מעתיק את החדר של שיעור לשיעור החדש. אם החדר תפוס או לא זמין — השיעור נשאר בלי חדר,
 * ופרטיו נוספים לרשימה כדי להציג למשתמשת אילו שיעורים צריך לשבץ להם חדר אחר.
 */
function copyRoomOrCollect(sourceId, targetId, roomConflicts) {
  const conflict = tryCopyLessonRoom(db, sourceId, targetId);
  if (!conflict) return;
  const slot = db.prepare(`
    SELECT s.*, t.name AS teacher_name FROM schedule_slots s
    LEFT JOIN teachers t ON t.id = s.teacher_id WHERE s.id = ?
  `).get(targetId);
  roomConflicts.push({
    ...conflict,
    date: conflict.date || addDays(slot.week_start, Number(slot.day_of_week)),
    day_of_week: Number(slot.day_of_week),
    start_time: slot.start_time,
    end_time: slot.end_time,
    subject: slot.subject,
    class_year: slot.class_year,
    class_parallel: slot.class_parallel,
    teacher_name: slot.teacher_name || null
  });
}

// מילוי שבועות ריקים — ממלא כל שבוע ריק מהשבוע הנוכחי עד סוף השנה על פי הקרוב שלפניו
app.post('/api/schedule/fill-empty-weeks', async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
      return res.status(403).json({ error: 'הרשאה נדרשת' });
    }
    await ensureSchoolYearHolidays();
    const today = todayInIsrael();
    const throughDate = getSchoolYearEnd();
    if (today > throughDate) return res.status(400).json({ error: 'שנת הלימודים כבר הסתיימה' });

    let totalCopied = 0;
    let weeksFilled = 0;
    const roomConflicts = [];

    for (let week = getWeekStart(today); week <= throughDate; week = addDays(week, 7)) {
      const existing = db.prepare('SELECT COUNT(*) AS c FROM schedule_slots WHERE week_start = ?').get(week);
      if (existing.c > 0) continue; // שבוע מלא — דלג

      // חפש שבוע מקור קרוב אחורה
      let fromWeek = null;
      for (let i = 1; i <= 8; i++) {
        const candidate = addDays(week, -7 * i);
        const count = db.prepare('SELECT COUNT(*) AS c FROM schedule_slots WHERE week_start = ?').get(candidate);
        if (count.c > 0) { fromWeek = candidate; break; }
      }
      if (!fromWeek) continue;

      const result = copyScheduleWeekIfEmpty(db, {
        fromWeek,
        toWeek: week,
        validateSlot: slot => validateConfiguredKodeshSlot(slot).valid,
        isSchoolHoliday: (w, day) => Boolean(schoolHolidayForDate(addDays(w, day))),
        createSeriesId: () => randomBytes(12).toString('hex'),
        onCopied: (newSlot, sourceId) => copyRoomOrCollect(sourceId, newSlot.id, roomConflicts)
      });
      if (result.reason === 'copied') {
        totalCopied += result.copied;
        weeksFilled++;
      }
    }

    res.json({ success: true, weeks_filled: weeksFilled, lessons_copied: totalCopied, rooms_skipped: roomConflicts });
  } catch (err) {
    console.error('fill-empty-weeks failed:', err.message);
    res.status(500).json({ error: `מילוי השבועות הריקים נכשל: ${err.message}` });
  }
});

// מילוי שבועות שעברו — מעתיק שבוע מקור לכל שבוע ריק מתאריך תחילת הלימודים ועד השבוע הנוכחי
// (לצורך הזנת נוכחות לאחור). שינויים חד-פעמיים בשבוע המקור לא מועתקים.
app.post('/api/schedule/fill-past-weeks', async (req, res) => {
  try {
    if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
      return res.status(403).json({ error: 'הרשאה נדרשת' });
    }
    const { from_date, source_week } = req.body || {};
    const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
    if (!isDate(from_date) || !isDate(source_week)) {
      return res.status(400).json({ error: 'יש לבחור תאריך התחלה ושבוע מקור' });
    }
    await ensureSchoolYearHolidays();
    const currentWeek = getWeekStart(todayInIsrael());
    const sourceWeek = getWeekStart(source_week);
    if (from_date >= currentWeek) {
      return res.status(400).json({ error: 'תאריך ההתחלה צריך להיות לפני השבוע הנוכחי' });
    }
    if (from_date < addDays(currentWeek, -366)) {
      return res.status(400).json({ error: 'אפשר למלא לכל היותר שנה אחורה' });
    }
    const sourceCount = db.prepare('SELECT COUNT(*) AS c FROM schedule_slots WHERE week_start = ?').get(sourceWeek).c;
    if (!sourceCount) return res.status(400).json({ error: 'בשבוע המקור אין שיעורים' });

    const roomConflicts = [];
    const result = fillPastScheduleWeeks(db, {
      fromDate: from_date,
      untilWeek: currentWeek,
      sourceWeek,
      validateSlot: slot => validateConfiguredKodeshSlot(slot).valid,
      isSchoolHoliday: (week, day) => Boolean(schoolHolidayForDate(addDays(week, day))),
      createSeriesId: () => randomBytes(12).toString('hex'),
      onCopied: (newSlot, sourceId) => copyRoomOrCollect(sourceId, newSlot.id, roomConflicts)
    });
    res.json({ success: true, ...result, rooms_skipped: roomConflicts });
  } catch (err) {
    console.error('fill-past-weeks failed:', err.message);
    res.status(500).json({ error: `מילוי השבועות שעברו נכשל: ${err.message}` });
  }
});

app.post('/api/schedule/copy-school-year', async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const sourceDate = String(req.body?.source_week || '');
  const throughDate = String(req.body?.through_date || getSchoolYearEnd());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(sourceDate)) {
    return res.status(400).json({ error: 'יש לבחור תאריך תקין לשבוע המקור' });
  }
  const parsedEndDate = new Date(`${throughDate}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(throughDate) || Number.isNaN(parsedEndDate.getTime()) ||
      parsedEndDate.toISOString().slice(0, 10) !== throughDate || throughDate < todayInIsrael()) {
    return res.status(400).json({ error: 'יש לבחור תאריך סיום תקין בעתיד' });
  }
  db.prepare(`
    INSERT INTO schedule_settings (setting_key, setting_value) VALUES ('school_year_end', ?)
    ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value
  `).run(throughDate);
  const sourceWeek = getWeekStart(sourceDate);
  if (sourceWeek > throughDate) return res.status(400).json({ error: 'שבוע המקור חייב להיות לפני סוף שנת הלימודים' });

  const today = todayInIsrael();
  const firstWeek = getWeekStart(today);
  if (firstWeek > throughDate) return res.status(400).json({ error: 'שנת הלימודים כבר הסתיימה' });

  try {
    await ensureSchoolYearHolidays();
    const roomConflicts = [];
    const result = copyScheduleAcrossYear(db, {
      sourceWeek,
      firstWeek,
      throughDate,
      validateSlot: slot => validateConfiguredKodeshSlot(slot).valid,
      isSchoolHoliday: (week, day) => Boolean(schoolHolidayForDate(addDays(week, day))),
      createSeriesId: () => randomBytes(12).toString('hex'),
      onCopied: (sourceId, targetId) => copyRoomOrCollect(sourceId, targetId, roomConflicts),
      onLinked: (sourceId, targetId) => copyRoomOrCollect(sourceId, targetId, roomConflicts)
    });
    if (result.reason === 'source_empty') return res.status(404).json({ error: 'לא נמצאו שיעורים בשבוע המקור' });
    if (result.reason === 'source_has_one_time_changes') {
      return res.status(400).json({ error: 'שבוע המקור כולל שינויים חד־פעמיים; בחרי שבוע בסיס אחר' });
    }
    res.json({ ...result, source_week: sourceWeek, through_date: throughDate, rooms_skipped: roomConflicts });
  } catch (error) {
    console.error('School-year schedule copy failed:', error);
    if (error.message.includes('החדר')) {
      return res.status(409).json({ error: `שכפול המערכת נכשל: ${error.message}` });
    }
    res.status(500).json({ error: 'שכפול המערכת לשנת הלימודים נכשל' });
  }
});

// Copy previous week's schedule to a new week
app.post('/api/schedule/copy-week', async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  await ensureSchoolYearHolidays();
  const { from_week, to_week } = req.body || {};
  if (!from_week || !to_week) return res.status(400).json({ error: 'חסרים פרמטרים: from_week, to_week' });
  const change = scheduleChangeInput({ ...req.body, change_scope: 'once' });
  if (change.error) return res.status(400).json({ error: change.error });
  const existing = db.prepare('SELECT COUNT(*) AS c FROM schedule_slots WHERE week_start = ?').get(to_week);
  if (existing.c > 0) return res.status(400).json({ error: 'שבוע היעד כבר מכיל שיעורים' });

  // כשחדר תפוס בשבוע היעד: בלי skip_room_conflicts — לא מעתיקים כלום ומחזירים את רשימת ההתנגשויות;
  // עם skip_room_conflicts — מעתיקים את כל השיעורים, והשיעורים שחדרם תפוס נשארים בלי חדר.
  const skipRoomConflicts = req.body?.skip_room_conflicts === true;
  const roomConflicts = [];
  const abortForConflicts = new Error('ROOM_CONFLICTS_FOUND');

  let result;
  try {
    result = db.transaction(() => {
      const copyResult = copyScheduleWeekIfEmpty(db, {
        fromWeek: from_week,
        toWeek: to_week,
        validateSlot: slot => validateConfiguredKodeshSlot(slot).valid,
        isSchoolHoliday: (week, day) => Boolean(schoolHolidayForDate(addDays(week, day))),
        createSeriesId: () => randomBytes(12).toString('hex'),
        onCopied: (slot, sourceId) => {
          copyRoomOrCollect(sourceId, slot.id, roomConflicts);
          db.prepare(`UPDATE schedule_slots SET change_scope = 'once', change_category = ?, change_reason = ? WHERE id = ?`)
            .run(change.category, change.reason, slot.id);
          recordScheduleChange({
            slot, action: 'add', change, fromTeacherId: slot.teacher_id,
            toTeacherId: slot.teacher_id, userId: req.user?.id
          });
        }
      });
      if (roomConflicts.length && !skipRoomConflicts) throw abortForConflicts; // מבטל את כל ההעתקה
      return copyResult;
    })();
  } catch (error) {
    if (error === abortForConflicts) {
      return res.status(409).json({
        error: `העתקת השבוע נכשלה: ${roomConflicts.length === 1 ? 'חדר אחד תפוס' : `${roomConflicts.length} חדרים תפוסים`} בשבוע היעד`,
        room_conflicts: roomConflicts
      });
    }
    console.error('Schedule week copy failed:', error);
    return res.status(409).json({ error: `העתקת השבוע נכשלה: ${error.message}` });
  }
  if (result.reason === 'source_empty') return res.status(404).json({ error: 'לא נמצאו שיעורים בשבוע המקור' });
  res.json({ copied: result.copied, skipped: result.skipped, to_week, rooms_skipped: roomConflicts });
});

app.put('/api/schedule/:id', async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  await ensureSchoolYearHolidays();
  const { teacher_id, start_time, end_time, subject, allow_conflicts } = req.body || {};
  const change = scheduleChangeInput(req.body);
  const current = db.prepare('SELECT * FROM schedule_slots WHERE id=?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'שיעור לא נמצא' });
  if (change.error) return res.status(400).json({ error: change.error });
  const rawRequestedDay = req.body?.day_of_week;
  const requestedDay = rawRequestedDay === undefined ? Number(current.day_of_week) : Number(rawRequestedDay);
  if (!Number.isInteger(requestedDay) || requestedDay < 0 || requestedDay > 4 ||
      (rawRequestedDay !== undefined && typeof rawRequestedDay !== 'number' &&
       (typeof rawRequestedDay !== 'string' || !/^[0-4]$/.test(rawRequestedDay)))) {
    return res.status(400).json({ error: 'יש לבחור יום תקין' });
  }
  const hasRequestedRoom = Object.prototype.hasOwnProperty.call(req.body || {}, 'room_number');
  const currentRoom = db.prepare('SELECT room_number FROM room_lesson_bookings WHERE slot_id = ?').get(current.id)?.room_number || null;
  const requestedRoomNumber = hasRequestedRoom ? req.body.room_number : currentRoom;
  const selectedRoom = requestedRoomNumber == null || requestedRoomNumber === '' ? null : String(requestedRoomNumber).trim();
  if (selectedRoom && !db.prepare('SELECT 1 FROM rooms WHERE number = ? AND usable = 1').get(selectedRoom)) {
    return res.status(400).json({ error: 'החדר שנבחר אינו זמין לשיבוץ' });
  }
  const { class_year, class_parallel } = current;
  const currentHoliday = schoolHolidayForDate(addDays(current.week_start, Number(current.day_of_week)));
  if (currentHoliday) return res.status(409).json({ error: `אין לימודים בחג ${currentHoliday.title}` });
  if (change.scope === 'once') {
    const targetHoliday = schoolHolidayForDate(addDays(current.week_start, requestedDay));
    if (targetHoliday) return res.status(409).json({ error: `אין לימודים בחג ${targetHoliday.title}` });
  }
  if (change.scope === 'permanent' && current.week_start < currentScheduleWeek()) {
    return res.status(400).json({ error: 'שינוי קבוע מתחיל מהשבוע הנוכחי; בחרי שיעור מהשבוע הנוכחי או משבוע עתידי' });
  }
  const seriesId = current.series_id || randomBytes(12).toString('hex');
  let targets = [current];
  if (change.scope === 'permanent') {
    const planned = collectFutureScheduleOccurrences(db, {
      sourceSlot: current,
      seriesId,
      weeks: weeksForScheduleChange(current.week_start, current.day_of_week, change.scope)
    });
    if (planned.error) return res.status(409).json({ error: planned.error });
    targets = planned.targets.filter(target => !schoolHolidayForDate(addDays(target.week_start, requestedDay)));
  }
  if (!targets.length) return res.status(409).json({ error: 'לא נמצאו מועדים תקינים לעדכון' });
  const conflicts = new Set();
  for (const target of targets) {
    const targetDate = addDays(target.week_start, requestedDay);
    const eventConflict = db.prepare(`
      SELECT * FROM calendar_events
      WHERE event_date = ? AND source_sheet = 'ידני' AND class_scope != 'none'
    `).all(targetDate).find(event => calendarEventAffectsLesson(
      event, targetDate, target.class_year, target.class_parallel, start_time, end_time
    ));
    if (eventConflict) return res.status(409).json({ error: `לא ניתן לקבוע שיעור בזמן האירוע "${eventConflict.title}" בתאריך ${targetDate}` });
    const availability = validateConfiguredKodeshSlot({ class_year: target.class_year, day_of_week: requestedDay, start_time, end_time });
    if (!availability.valid) return res.status(400).json({ error: availability.error });
    if (findClassTimeConflict(db, {
      class_year: target.class_year, class_parallel: target.class_parallel,
      day_of_week: requestedDay, start_time, end_time,
      week_start: target.week_start, excludeId: target.id || 0
    })) {
      return res.status(409).json({ error: `כבר קיים שיעור לכיתה ${target.class_year}${target.class_parallel} בשעה זו בשבוע ${target.week_start}` });
    }
    if (findTeacherClassDayConflict({
      teacher_id, class_year: target.class_year, class_parallel: target.class_parallel,
      day_of_week: requestedDay, week_start: target.week_start, excludeId: target.id || 0
    })) conflicts.add('sameClassDay');
    const teacherConflicts = findTeacherTimeConflicts(db, {
      teacher_id, day_of_week: requestedDay, start_time, end_time,
      week_start: target.week_start, excludeId: target.id || 0
    });
    if (teacherConflicts.some(teacherConflict =>
      String(teacherConflict.class_year) !== String(target.class_year) ||
      String(teacherConflict.class_parallel) !== String(target.class_parallel)
    )) conflicts.add('teacher');
  }
  if (conflicts.size && allow_conflicts !== true) {
    return res.status(409).json(scheduleConflictConfirmation(conflicts));
  }
  const update = db.prepare(`
    UPDATE schedule_slots SET teacher_id=?, day_of_week=?, start_time=?, end_time=?, subject=?, series_id=?,
      change_scope=?, change_category=?, change_reason=?, change_from_teacher_id=?, change_from_teacher_name=?
    WHERE id=?
  `);
  const insert = db.prepare(`
    INSERT INTO schedule_slots (
      teacher_id, class_year, class_parallel, day_of_week, start_time, end_time, subject,
      week_start, series_id, change_scope, change_category, change_reason,
      change_from_teacher_id, change_from_teacher_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  try {
  db.transaction(() => targets.forEach(target => {
    let slotId = target.id;
    const occurrenceChange = occurrenceChangeMetadata({
      change, changedWeekStart: current.week_start, occurrenceWeekStart: target.week_start,
      fromTeacherId: target.teacher_id, fromTeacherName: teacherName(target.teacher_id)
    });
    if (target.isNewOccurrence) {
      slotId = insert.run(
        teacher_id, target.class_year, target.class_parallel, requestedDay,
        start_time, end_time, subject || null, target.week_start, seriesId, occurrenceChange.change_scope,
        occurrenceChange.change_category, occurrenceChange.change_reason,
        occurrenceChange.change_from_teacher_id, occurrenceChange.change_from_teacher_name
      ).lastInsertRowid;
      if (!hasRequestedRoom) copyLessonRoom(db, current.id, slotId);
    } else {
      update.run(teacher_id, requestedDay, start_time, end_time, subject || null, seriesId, occurrenceChange.change_scope,
        occurrenceChange.change_category, occurrenceChange.change_reason,
        occurrenceChange.change_from_teacher_id, occurrenceChange.change_from_teacher_name, target.id);
    }
    if (selectedRoom) {
      assignLesson(db, {
        id: Number(slotId), week_start: target.week_start, day_of_week: requestedDay,
        start_time, end_time
      }, selectedRoom);
    } else {
      db.prepare('DELETE FROM room_lesson_bookings WHERE slot_id = ?').run(slotId);
    }
    recordScheduleChange({
      slot: { ...target, id: slotId, series_id: seriesId, day_of_week: requestedDay, start_time, end_time, subject },
      action: 'update', change, fromTeacherId: target.teacher_id, toTeacherId: teacher_id,
      userId: req.user?.id
    });
  }))();
  } catch (error) {
    if (error.message.includes('ROOM_CONFLICT') || error.message.includes('ROOM_INVALID_TIME') || error.message.includes('החדר תפוס')) {
      return res.status(409).json({ error: 'לא ניתן לשנות את השיעור: החדר תפוס או שעות השיעור אינן תקינות' });
    }
    console.error('Schedule update failed:', error);
    return res.status(500).json({ error: 'עדכון השיעור נכשל' });
  }
  res.json({ success: true, updated: targets.length });
});

app.delete('/api/schedule/:id', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const current = db.prepare('SELECT * FROM schedule_slots WHERE id=?').get(req.params.id);
  if (!current) return res.status(404).json({ error: 'שיעור לא נמצא' });
  const change = scheduleChangeInput(req.body);
  if (change.error) return res.status(400).json({ error: change.error });
  if (change.scope === 'permanent' && current.week_start < currentScheduleWeek()) {
    return res.status(400).json({ error: 'מחיקה קבועה מתחילה מהשבוע הנוכחי; בחרי שיעור מהשבוע הנוכחי או משבוע עתידי' });
  }
  if (change.scope === 'permanent' && !current.series_id) {
    return res.status(400).json({ error: 'יש להשלים תחילה את המערכת לכל השנה כדי למחוק את כל ההופעות' });
  }
  const targets = change.scope === 'permanent' && current.series_id
    ? db.prepare('SELECT * FROM schedule_slots WHERE series_id = ? AND week_start >= ? AND week_start <= ? ORDER BY week_start')
      .all(current.series_id, current.week_start, getSchoolYearEnd())
      .filter(target => addDays(target.week_start, Number(target.day_of_week)) <= getSchoolYearEnd())
    : [current];
  db.transaction(() => targets.forEach(target => {
    recordScheduleChange({ slot: target, action: 'delete', change, fromTeacherId: target.teacher_id, userId: req.user?.id });
    db.prepare('DELETE FROM schedule_slots WHERE id=?').run(target.id);
  }))();
  res.json({ success: true, deleted: targets.length });
});

// Delete entire week
app.delete('/api/schedule/week/:week_start', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const change = scheduleChangeInput({ ...req.body, change_scope: 'once' });
  if (change.error) return res.status(400).json({ error: change.error });
  const slots = db.prepare('SELECT * FROM schedule_slots WHERE week_start=?').all(req.params.week_start);
  db.transaction(() => slots.forEach(slot => {
    recordScheduleChange({ slot, action: 'delete', change, fromTeacherId: slot.teacher_id, userId: req.user?.id });
    db.prepare('DELETE FROM schedule_slots WHERE id=?').run(slot.id);
  }))();
  res.json({ deleted: slots.length });
});

// ?? Weekly Sheets – PDF Data ???????????????????????????????????
// Returns JSON with all data needed to render the printable sheets
app.get('/api/attendance/weekly-sheets', async (req, res) => {
  try {
    await ensureSchoolYearHolidays();
    const { week } = req.query;
    const weekStart = week || getWeekStart(new Date().toISOString().split('T')[0]);

    // Get all slots for this week grouped by teacher then by class
    const slots = db.prepare(`
      SELECT s.*, t.name AS teacher_name, t.subject AS teacher_subject
      FROM schedule_slots s
      JOIN teachers t ON t.id = s.teacher_id
      WHERE s.week_start = ?
      ORDER BY t.name, s.class_year, s.class_parallel, s.day_of_week
    `).all(weekStart).filter(slot =>
      !schoolHolidayForDate(addDays(weekStart, Number(slot.day_of_week)))
    );

    if (!slots.length) return res.json({ week_start: weekStart, sheets: [], changes: [] });

  // Build date for each day: weekStart + day_of_week
  function slotDate(slot) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + slot.day_of_week);
    return d.toISOString().split('T')[0];
  }

  // Group: teacher ? class ? days
  const teacherMap = new Map();
  const activeSlots = [];
  for (const slot of slots) {
    const lessonDate = slotDate(slot);
    const cancelledByEvent = db.prepare(`
      SELECT * FROM calendar_events
      WHERE event_date = ? AND source_sheet = 'ידני' AND class_scope != 'none'
    `).all(lessonDate).some(event => calendarEventAffectsLesson(
      event, lessonDate, slot.class_year, slot.class_parallel, slot.start_time, slot.end_time
    ));
    if (cancelledByEvent) continue;
    activeSlots.push(slot);
    if (!teacherMap.has(slot.teacher_id)) {
      teacherMap.set(slot.teacher_id, {
        teacher_id: slot.teacher_id,
        teacher_name: slot.teacher_name,
        classes: new Map()
      });
    }
    const teacher = teacherMap.get(slot.teacher_id);
    const classKey = `${slot.class_year}${slot.class_parallel}`;
    if (!teacher.classes.has(classKey)) {
      teacher.classes.set(classKey, {
        class_year: slot.class_year,
        class_parallel: slot.class_parallel,
        class_name: `${slot.class_year}${slot.class_parallel}`,
        days: []
      });
    }
    const cls = teacher.classes.get(classKey);
    cls.days.push({
      slot_id: slot.id,
      day_of_week: slot.day_of_week,
      day_name: DAYS_HE[slot.day_of_week],
      lesson_date: lessonDate,
      start_time: slot.start_time,
      end_time: slot.end_time,
      subject: slot.subject || slot.teacher_subject || '',
      barcode: encodeAttendanceCode(slot.teacher_id, slot.class_year, slot.class_parallel, lessonDate)
    });

    // Get students for this class
    teacher.classes.get(classKey)._studentsLoaded = true;
  }

  // Load students per class
  const sheets = [];
  for (const teacher of teacherMap.values()) {
    for (const cls of teacher.classes.values()) {
      const students = db.prepare(`
        SELECT id_number, name
        FROM students
        WHERE year = ? AND parallel = ?
      `).all(cls.class_year, cls.class_parallel).sort(compareByLastName);

      const studentBarcodes = students.map(s => ({
        id_number: s.id_number,
        name: s.name,
        barcode: `STU-${s.id_number}`
      }));

      sheets.push({
        teacher_id: teacher.teacher_id,
        teacher_name: teacher.teacher_name,
        class_year: cls.class_year,
        class_parallel: cls.class_parallel,
        class_name: cls.class_name,
        week_start: weekStart,
        days: cls.days,
        students: studentBarcodes
      });
    }
  }

  const changes = activeSlots.filter(slot => slot.change_reason).map(slot => {
    const lessonDate = slotDate(slot);
    const students = db.prepare(`
      SELECT id_number, name FROM students WHERE year = ? AND parallel = ?
    `).all(slot.class_year, slot.class_parallel).sort(compareByLastName).map(student => ({
      ...student, barcode: `STU-${student.id_number}`
    }));
    return {
      changed_slot_id: slot.id,
      teacher_id: slot.teacher_id,
      teacher_name: slot.teacher_name,
      class_year: slot.class_year,
      class_parallel: slot.class_parallel,
      class_name: `${slot.class_year}${slot.class_parallel}`,
      week_start: weekStart,
      change_category: slot.change_category,
      change_reason: slot.change_reason,
      change_from_teacher_name: slot.change_from_teacher_name,
      days: [{
        slot_id: slot.id,
        day_of_week: slot.day_of_week,
        day_name: DAYS_HE[slot.day_of_week],
        lesson_date: lessonDate,
        start_time: slot.start_time,
        end_time: slot.end_time,
        subject: slot.subject || slot.teacher_subject || '',
        barcode: encodeAttendanceCode(slot.teacher_id, slot.class_year, slot.class_parallel, lessonDate)
      }],
      students
    };
  });
    res.json({ week_start: weekStart, sheets, changes });
  } catch (error) {
    console.error('Weekly sheets error:', error);
    return res.status(500).json({ error: 'שגיאה בטעינת גיליונות ההשתתפות' });
  }
});

// ?? Track Weekly Sheets – attendance sheets for track (specialization) lessons ??
// Returns JSON with all data needed to render printable sheets for track_schedule_slots
app.get('/api/attendance/track-weekly-sheets', async (req, res) => {
  try {
    await ensureSchoolYearHolidays();
    const { week } = req.query;
    const weekStart = week || getWeekStart(new Date().toISOString().split('T')[0]);

    // Check if track_schedule_slots table exists
    const tableExists = db.prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='track_schedule_slots'"
    ).get();
    if (!tableExists) return res.json({ week_start: weekStart, sheets: [] });

    // Get all track slots (track lessons are weekly-recurring, not week-specific)
    const slots = db.prepare(`
      SELECT s.*,
        t.name AS teacher_name, t.subject AS teacher_subject,
        tr.name AS track_name, tr.id AS track_id
      FROM track_schedule_slots s
      JOIN teachers t ON t.id = s.teacher_id
      JOIN tracks tr ON tr.id = s.track_id
      ORDER BY tr.name, s.study_year, s.day_of_week, s.start_time
    `).all().filter(slot =>
      !schoolHolidayForDate(addDays(weekStart, Number(slot.day_of_week)))
    );

    if (!slots.length) return res.json({ week_start: weekStart, sheets: [] });

    function slotDate(slot) {
      return addDays(weekStart, Number(slot.day_of_week));
    }

    // Build barcode for track attendance: TRK-T{teacherId}-TR{trackId}-{year}-{date}
    function encodeTrackAttendanceCode(teacherId, trackId, studyYear, date) {
      return `TRK-T${teacherId}-TR${trackId}-${studyYear}-${date}`;
    }

    // Group: track → study_year → (teacher, days)
    // Each unique (track, study_year, teacher) combination becomes one sheet
    const sheetMap = new Map();
    for (const slot of slots) {
      const sheetKey = `${slot.track_id}|${slot.study_year}|${slot.teacher_id}`;
      if (!sheetMap.has(sheetKey)) {
        sheetMap.set(sheetKey, {
          teacher_id: slot.teacher_id,
          teacher_name: slot.teacher_name,
          track_id: slot.track_id,
          track_name: slot.track_name,
          study_year: slot.study_year,
          week_start: weekStart,
          days: []
        });
      }
      const sheet = sheetMap.get(sheetKey);
      sheet.days.push({
        slot_id: slot.id,
        day_of_week: slot.day_of_week,
        day_name: DAYS_HE[slot.day_of_week],
        lesson_date: slotDate(slot),
        start_time: slot.start_time,
        end_time: slot.end_time,
        subject: slot.subject || slot.teacher_subject || slot.period_name || '',
        barcode: encodeTrackAttendanceCode(slot.teacher_id, slot.track_id, slot.study_year, slotDate(slot))
      });
    }

    // Load students for each sheet (students in this track + study_year)
    const sheets = [];
    for (const sheet of sheetMap.values()) {
      // Get track aliases to match students
      const trackRow = db.prepare('SELECT name FROM tracks WHERE id = ?').get(sheet.track_id);
      const aliases = db.prepare('SELECT name FROM tracks WHERE merged_into = ?')
        .all(sheet.track_id).map(r => r.name);
      const allNames = trackRow ? [trackRow.name, ...aliases] : [];

      // Fetch students in this track and study_year
      let students = [];
      if (allNames.length) {
        const placeholders = allNames.map(() => '?').join(', ');
        students = db.prepare(`
          SELECT id_number, name FROM students
          WHERE year = ? AND track IN (${placeholders})
          ORDER BY name
        `).all(sheet.study_year, ...allNames).sort(compareByLastName);
      }

      sheets.push({
        ...sheet,
        students: students.map(s => ({
          id_number: s.id_number,
          name: s.name,
          barcode: `STU-${s.id_number}`
        }))
      });
    }

    res.json({ week_start: weekStart, sheets });
  } catch (error) {
    console.error('Track weekly sheets error:', error);
    return res.status(500).json({ error: 'שגיאה בטעינת גיליונות ההשתתלולים' });
  }
});

// ?? Attendance Sessions CRUD ???????????????????????????????????

// Resolve or create a session from a scanned attendance barcode
// barcode format: A + 14 digits (see attendance-barcode.js), or the old ATT-T{teacherId}-{year}{parallel}-{date}
app.post('/api/attendance/scan-session', async (req, res) => {
  try {
    await ensureSchoolYearHolidays();
    const { barcode } = req.body || {};
    if (!barcode) return res.status(400).json({ error: 'ברקוד חסר' });

    const parsed = parseAttendanceCode(barcode);
    if (!parsed) return res.status(400).json({ error: 'ברקוד לא מוכר — פורמט שגוי' });
    const { teacherId, classParallel, date: lessonDate } = parsed;
    let classYear = parsed.classYear;

  // ברקוד ישן שהאות העברית שבו נקראה משובשת: משלימים את השנה ממערכת השעות של המורה באותו יום
  if (!classYear) {
    const years = db.prepare(`
      SELECT DISTINCT class_year FROM schedule_slots
      WHERE teacher_id=? AND class_parallel=? AND day_of_week=? AND week_start=?
    `).all(teacherId, classParallel, new Date(lessonDate).getDay(), getWeekStart(lessonDate)).map(r => r.class_year);
    if (years.length !== 1) {
      return res.status(400).json({ error: 'לא ניתן לזהות את הכיתה מהברקוד. יש להדפיס את דף הנוכחות מחדש' });
    }
    classYear = years[0];
  }

  const schoolHoliday = schoolHolidayForDate(lessonDate);
  if (schoolHoliday) return res.status(409).json({ error: `אין לימודים בחג ${schoolHoliday.title}` });

  const teacher = db.prepare('SELECT * FROM teachers WHERE id=?').get(teacherId);
  if (!teacher) return res.status(404).json({ error: 'מורה לא נמצאה' });

  // Find matching slot for subject/time info
  const weekStart = getWeekStart(lessonDate);
  const dayOfWeek = new Date(lessonDate).getDay();
  const slot = db.prepare(`
    SELECT * FROM schedule_slots
    WHERE teacher_id=? AND class_year=? AND class_parallel=? AND day_of_week=? AND week_start=?
  `).get(teacherId, classYear, classParallel, dayOfWeek, weekStart);

  const cancelledEvent = db.prepare(`
    SELECT * FROM calendar_events
    WHERE event_date = ? AND source_sheet = 'ידני' AND class_scope != 'none'
  `).all(lessonDate).find(event => calendarEventAffectsLesson(
    event, lessonDate, classYear, classParallel, slot?.start_time, slot?.end_time
  ));
  if (cancelledEvent) {
    return res.status(409).json({ error: `אין שיעור בתאריך זה: ${cancelledEvent.title}` });
  }

  // Get or create session
  let session = db.prepare(`
    SELECT * FROM attendance_sessions
    WHERE teacher_id=? AND class_year=? AND class_parallel=? AND lesson_date=?
  `).get(teacherId, classYear, classParallel, lessonDate);

  if (!session) {
    const result = db.prepare(`
      INSERT INTO attendance_sessions (slot_id, teacher_id, class_year, class_parallel, lesson_date, subject, start_time, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(slot?.id || null, teacherId, classYear, classParallel, lessonDate,
           slot?.subject || teacher.subject || null,
           slot?.start_time || null, req.user?.id || null);
    session = db.prepare('SELECT * FROM attendance_sessions WHERE id=?').get(result.lastInsertRowid);
    }

    // Count students in class
    const studentCount = db.prepare(`SELECT COUNT(*) AS c FROM students WHERE year=? AND parallel=?`).get(classYear, classParallel).c;

    // Existing records
    const records = db.prepare(`
      SELECT r.id_number, r.status, s.name
      FROM attendance_records r
      JOIN students s ON s.id_number = r.id_number
      WHERE r.session_id=?
    `).all(session.id);

    res.json({
      session,
      teacher,
      class_name: `${classYear}${classParallel}`,
      lesson_date: lessonDate,
      student_count: studentCount,
      records,
      subject: session.subject || '',
      start_time: session.start_time || ''
    });
  } catch (error) {
    console.error('Attendance scan-session error:', error);
    return res.status(500).json({ error: 'שגיאה בהוצאת או יצירת סשן הנוכחות' });
  }
});

// Get session details with full student list
app.get('/api/attendance/sessions/:id', (req, res) => {
  const session = db.prepare(`
    SELECT s.*, t.name AS teacher_name
    FROM attendance_sessions s
    JOIN teachers t ON t.id = s.teacher_id
    WHERE s.id=?
  `).get(req.params.id);
  if (!session) return res.status(404).json({ error: 'סשן לא נמצא' });

  const students = db.prepare(`
    SELECT st.id_number, st.name,
      COALESCE(r.status, 'present') AS status,
      r.recorded_at
    FROM students st
    LEFT JOIN attendance_records r ON r.id_number = st.id_number AND r.session_id = ?
    WHERE st.year = ? AND st.parallel = ?
  `).all(session.id, session.class_year, session.class_parallel).sort(compareByLastName);

  res.json({ session, students });
});

// Record absent students from barcode scan
app.post('/api/attendance/sessions/:id/absent', (req, res) => {
  if (!getUserPermissions(req.user.role).attendance?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בנוכחות' });
  }
  const session = db.prepare('SELECT * FROM attendance_sessions WHERE id=?').get(req.params.id);
  if (!session) return res.status(404).json({ error: 'סשן לא נמצא' });
  if (session.locked) return res.status(400).json({ error: 'הסשן נעול ולא ניתן לעדכון' });

  const { id_number } = req.body || {};
  if (!id_number) return res.status(400).json({ error: 'מספר זהות חסר' });

  const student = db.prepare('SELECT id_number, name FROM students WHERE id_number=?').get(String(id_number));
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });

  db.prepare(`
    INSERT INTO attendance_records (session_id, id_number, status, recorded_by)
    VALUES (?, ?, 'absent', ?)
    ON CONFLICT(session_id, id_number) DO UPDATE SET status='absent', recorded_by=excluded.recorded_by, recorded_at=datetime('now')
  `).run(session.id, student.id_number, req.user?.id || null);

  res.json({ success: true, id_number: student.id_number, name: student.name, status: 'absent' });
});

// Record late students from barcode scan
app.post('/api/attendance/sessions/:id/late', (req, res) => {
  if (!getUserPermissions(req.user.role).attendance?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בנוכחות' });
  }
  const session = db.prepare('SELECT * FROM attendance_sessions WHERE id=?').get(req.params.id);
  if (!session) return res.status(404).json({ error: 'סשן לא נמצא' });
  if (session.locked) return res.status(400).json({ error: 'הסשן נעול ולא ניתן לעדכון' });

  const { id_number } = req.body || {};
  if (!id_number) return res.status(400).json({ error: 'מספר זהות חסר' });

  const student = db.prepare('SELECT id_number, name FROM students WHERE id_number=?').get(String(id_number));
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });

  db.prepare(`
    INSERT INTO attendance_records (session_id, id_number, status, recorded_by)
    VALUES (?, ?, 'late', ?)
    ON CONFLICT(session_id, id_number) DO UPDATE SET status='late', recorded_by=excluded.recorded_by, recorded_at=datetime('now')
  `).run(session.id, student.id_number, req.user?.id || null);

  res.json({ success: true, id_number: student.id_number, name: student.name, status: 'late' });
});

// Lock/finalize a session (mark as done)
app.post('/api/attendance/sessions/:id/lock', (req, res) => {
  if (!getUserPermissions(req.user.role).attendance?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בנוכחות' });
  }
  const session = db.prepare('SELECT id FROM attendance_sessions WHERE id=?').get(req.params.id);
  if (!session) return res.status(404).json({ error: 'סשן לא נמצא' });
  db.prepare('UPDATE attendance_sessions SET locked=1 WHERE id=?').run(req.params.id);
  res.json({ success: true });
});

// Bulk update: submit full session results at once
app.put('/api/attendance/sessions/:id/records', (req, res) => {
  if (!getUserPermissions(req.user.role).attendance?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בנוכחות' });
  }
  const session = db.prepare('SELECT * FROM attendance_sessions WHERE id=?').get(req.params.id);
  if (!session) return res.status(404).json({ error: 'סשן לא נמצא' });
  if (session.locked) return res.status(400).json({ error: 'הסשן נעול ולא ניתן לעדכון' });

  const { records } = req.body || {};
  if (!Array.isArray(records)) return res.status(400).json({ error: 'רשימת רשומות חסרה' });

  const upsert = db.prepare(`
    INSERT INTO attendance_records (session_id, id_number, status, recorded_by)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(session_id, id_number) DO UPDATE SET status=excluded.status, recorded_by=excluded.recorded_by, recorded_at=datetime('now')
  `);
  const del = db.prepare('DELETE FROM attendance_records WHERE session_id=? AND id_number=?');

  const tx = db.transaction(() => {
    for (const r of records) {
      if (!r.id_number || !r.status) continue;
      if (r.status === 'present') {
        del.run(session.id, r.id_number); // present = no record needed
      } else {
        upsert.run(session.id, r.id_number, r.status, req.user?.id || null);
      }
    }
  });
  tx();
  db.prepare('UPDATE attendance_sessions SET locked=1 WHERE id=?').run(session.id);
  res.json({ success: true });
});

// ?? Attendance Stats per student ???????????????????????????????
app.get('/api/students/:id_number/attendance', (req, res) => {
  const student = db.prepare('SELECT * FROM students WHERE id_number=?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });

  // All sessions the student should have attended (her class)
  const sessions = db.prepare(`
    SELECT s.id, s.lesson_date, s.subject, s.class_year, s.class_parallel,
      t.name AS teacher_name,
      COALESCE(r.status, 'present') AS status
    FROM attendance_sessions s
    JOIN teachers t ON t.id = s.teacher_id
    LEFT JOIN attendance_records r ON r.session_id = s.id AND r.id_number = ?
    WHERE s.class_year = ? AND s.class_parallel = ?
    ORDER BY s.lesson_date DESC
  `).all(student.id_number, student.year, student.parallel || '');

  // היעדרות בחופשה לחתונה / אירוסין — מאושרת ואינה נספרת באחוזים
  const absentDates = sessions.filter(s => s.status === 'absent').map(s => s.lesson_date);
  const excusedDates = addLeaveExcuses(
    excusedAbsenceDates(student, absentDates, getFamilyLeaveSettings(db), getCustomEventDates(db, student.id_number)),
    listApprovedLeave(db, student.id_number),
    absentDates
  );
  for (const sess of sessions) {
    if (sess.status === 'absent' && excusedDates.has(sess.lesson_date)) {
      sess.status = 'excused';
      sess.excused_reason = excusedDates.get(sess.lesson_date);
    }
  }

  // Summarize by subject (total = שיעורים שנספרים, בלי היעדרויות מאושרות)
  const bySubject = {};
  for (const sess of sessions) {
    const key = sess.subject || 'כללי';
    if (!bySubject[key]) bySubject[key] = { subject: key, teacher_name: sess.teacher_name, total: 0, absent: 0, late: 0, excused: 0 };
    if (sess.status === 'excused') { bySubject[key].excused++; continue; }
    bySubject[key].total++;
    if (sess.status === 'absent') bySubject[key].absent++;
    if (sess.status === 'late') bySubject[key].late++;
  }

  const summary = Object.values(bySubject);
  const totalExcused = sessions.filter(s => s.status === 'excused').length;
  const totalSessions = sessions.length - totalExcused;
  const totalAbsent = sessions.filter(s => s.status === 'absent').length;
  const totalLate = sessions.filter(s => s.status === 'late').length;

  res.json({
    student: { id_number: student.id_number, name: student.name, class_year: student.year, class_parallel: student.parallel },
    total_sessions: totalSessions,
    total_absent: totalAbsent,
    total_late: totalLate,
    total_excused: totalExcused,
    excused_days: [...excusedDates].map(([date, reason]) => ({ date, reason })),
    attendance_pct: totalSessions > 0 ? Math.round((1 - totalAbsent / totalSessions) * 100) : 100,
    by_subject: summary,
    sessions,
    // סטטוס מול סף הנוכחות (קודש / מסלול) ומכתבים שכבר הופקו
    attendance_status: attendanceReport.getStudentAttendanceDetails(db, student),
    approved_leave: listApprovedLeave(db, student.id_number)
  });
});

// ── ימי חופשה מאושרים (ידני) ─────────────────────────────────
app.get('/api/attendance/approved-leave/:id_number', (req, res) => {
  res.json(listApprovedLeave(db, req.params.id_number));
});

app.post('/api/attendance/approved-leave/:id_number', (req, res) => {
  if (!getUserPermissions(req.user.role).attendance?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בנוכחות' });
  }
  const student = db.prepare('SELECT id_number FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  try {
    const leave = addApprovedLeave(db, student.id_number, req.body, req.user.id);
    logActivity(req.user.id, 'נוספה חופשה מאושרת', 'student', student.id_number,
      `${leave.reason}: ${leave.from_date}${leave.to_date !== leave.from_date ? ` עד ${leave.to_date}` : ''}`);
    res.status(201).json(leave);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete('/api/attendance/approved-leave/:id_number/:leave_id', (req, res) => {
  if (!getUserPermissions(req.user.role).attendance?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בנוכחות' });
  }
  const leave = db.prepare('SELECT * FROM attendance_approved_leave WHERE id = ? AND id_number = ?')
    .get(Number(req.params.leave_id), req.params.id_number);
  if (!leave) return res.status(404).json({ error: 'החופשה לא נמצאה' });
  db.prepare('DELETE FROM attendance_approved_leave WHERE id = ?').run(leave.id);
  logActivity(req.user.id, 'נמחקה חופשה מאושרת', 'student', leave.id_number, leave.reason);
  res.json({ success: true });
});

// ?? Attendance report for students (secretary / admin) ????????
app.get('/api/attendance/students-report', (req, res) => {
  try {
    res.json(attendanceReport.buildAttendanceReport(db));
  } catch (error) {
    console.error('Attendance report error:', error);
    res.status(500).json({ error: 'שגיאה בהפקת דוח הנוכחות' });
  }
});

app.get('/api/attendance/thresholds', (req, res) => {
  res.json(attendanceReport.getAttendanceThresholds(db));
});

app.put('/api/attendance/thresholds', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  try {
    const thresholds = attendanceReport.saveAttendanceThresholds(db, req.body);
    logActivity(req.user.id, 'עודכנו ספי הנוכחות (קודש / מסלול)', 'settings', 'attendance_thresholds');
    res.json(thresholds);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// סף נוכחות אישי לתלמידה (קודש / מסלול). ערך ריק = ברירת המחדל הכללית
app.put('/api/students/:id_number/attendance-thresholds', (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  const student = db.prepare('SELECT id_number, name FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  try {
    const override = attendanceReport.saveStudentThresholdOverride(db, student.id_number, req.body || {});
    logActivity(req.user.id, 'עודכן סף נוכחות אישי', 'student', student.id_number,
      `קודש: ${override.kodesh_min_pct ?? 'ברירת מחדל'}, מסלול: ${override.track_min_pct ?? 'ברירת מחדל'}`);
    res.json(override);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.post('/api/attendance/letters', (req, res) => {
  if (!getUserPermissions(req.user.role).attendance?.edit) {
    return res.status(403).json({ error: 'אין לך הרשאת שינוי בנוכחות' });
  }
  try {
    const letter = attendanceReport.issueAttendanceLetter(db, req.body || {}, req.user.name, {
      issuedById: req.user.id, today: todayInIsrael()
    });
    const student = db.prepare('SELECT name FROM students WHERE id_number = ?').get(letter.id_number);
    const typeLabel = attendanceReport.LETTER_TYPES[letter.letter_type];
    logActivity(req.user.id, `הופק ${typeLabel} (${letter.category})`, 'student', letter.id_number, student?.name || '');
    res.json(letter);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// סוגי חופשה נוספים: תאריך האירוע של כל תלמידה
app.get('/api/students/:id_number/family-event-dates', (req, res) => {
  const student = db.prepare('SELECT id_number FROM students WHERE id_number=?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  const dates = getCustomEventDates(db, student.id_number);
  res.json({
    events: getFamilyLeaveSettings(db).custom.map(rule => ({
      id: rule.id, label: rule.label, enabled: rule.enabled, date: dates[rule.id] || null
    }))
  });
});

app.put('/api/students/:id_number/family-event-dates/:eventId', (req, res) => {
  const student = db.prepare('SELECT id_number, name FROM students WHERE id_number=?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  const rule = getFamilyLeaveSettings(db).custom.find(r => r.id === req.params.eventId);
  if (!rule) return res.status(404).json({ error: 'סוג החופשה לא נמצא' });
  try {
    const date = setCustomEventDate(db, student.id_number, rule.id, req.body?.date ?? null);
    logActivity(req.user.id, `עודכן תאריך ${rule.label}`, 'student', student.id_number, date || 'הוסר');
    res.json({ date });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Barcode image for an attendance session slot
app.get('/api/attendance/barcode', async (req, res) => {
  const { code } = req.query;
  if (!code) return res.status(400).json({ error: 'code חסר' });
  try {
    // אזור שקט (paddingwidth) משני הצדדים — בלעדיו סורקים מתקשים למצוא את תחילת הברקוד
    const png = await bwipjs.toBuffer({ bcid: 'code128', text: String(code), scale: 4, height: 12, includetext: false, paddingwidth: 10, backgroundcolor: 'FFFFFF' });
    res.type('image/png');
    res.send(png);
  } catch {
    res.status(500).json({ error: 'שגיאה ביצירת הברקוד' });
  }
});

// Barcode image for a student (student barcode = STU-{id_number})
app.get('/api/attendance/student-barcode/:id_number', async (req, res) => {
  const code = `STU-${req.params.id_number}`;
  try {
    const png = await bwipjs.toBuffer({ bcid: 'code128', text: code, scale: 4, height: 12, includetext: false, paddingwidth: 10, backgroundcolor: 'FFFFFF' });
    res.type('image/png');
    res.send(png);
  } catch {
    res.status(500).json({ error: 'שגיאה ביצירת הברקוד' });
  }
});

// ?? ברקודים מותאמים (מסך ניהול > ברקודים) ?????????????????????
// מטרות נוספות שהסמינר מגדיר; ראו custom-barcodes.js
app.get('/api/attendance/custom-barcodes', (req, res) => {
  res.json(customBarcodes.list());
});

app.post('/api/attendance/custom-barcodes', (req, res) => {
  try {
    const barcode = customBarcodes.create(req.body, req.user?.id);
    logActivity(req.user.id, 'נוסף ברקוד מותאם', 'custom_barcode', barcode.id, barcode.name);
    res.status(201).json(barcode);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// ברקוד שנסרק → פרטי הברקוד המותאם (לפני שמתחילים לסרוק תלמידות)
app.get('/api/attendance/custom-barcodes/resolve', (req, res) => {
  try {
    res.json(customBarcodes.resolve(req.query.code));
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.put('/api/attendance/custom-barcodes/:id', (req, res) => {
  try {
    const barcode = customBarcodes.update(Number(req.params.id), req.body);
    if (!barcode) return res.status(404).json({ error: 'הברקוד לא נמצא' });
    logActivity(req.user.id, 'עודכן ברקוד מותאם', 'custom_barcode', barcode.id, barcode.name);
    res.json(barcode);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.delete('/api/attendance/custom-barcodes/:id', (req, res) => {
  const barcode = customBarcodes.get(Number(req.params.id));
  if (!barcode) return res.status(404).json({ error: 'הברקוד לא נמצא' });
  customBarcodes.remove(barcode.id);
  logActivity(req.user.id, 'נמחק ברקוד מותאם', 'custom_barcode', barcode.id, barcode.name);
  res.json({ success: true });
});

app.get('/api/attendance/custom-barcodes/:id/scans', (req, res) => {
  const result = customBarcodes.listScans(Number(req.params.id), req.query.date);
  if (!result) return res.status(404).json({ error: 'הברקוד לא נמצא' });
  res.json(result);
});

app.post('/api/attendance/custom-barcodes/:id/scans', (req, res) => {
  try {
    res.json(customBarcodes.recordScan(Number(req.params.id), req.body?.id_number, req.user?.id));
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

app.delete('/api/attendance/custom-barcodes/:id/scans/:scanId', (req, res) => {
  if (!customBarcodes.removeScan(Number(req.params.id), Number(req.params.scanId))) {
    return res.status(404).json({ error: 'הסריקה לא נמצאה' });
  }
  res.json({ success: true });
});

// Update student's parallel (class number)
app.put('/api/students/:id_number/parallel', (req, res) => {
  const student = db.prepare('SELECT year FROM students WHERE id_number = ?').get(req.params.id_number);
  if (!student) return res.status(404).json({ error: 'תלמידה לא נמצאה' });
  const parallel = student.year === 'ג' ? null : (String(req.body?.parallel || '').trim() || null);
  const className = buildStudentClassName(student.year, parallel);
  db.prepare('UPDATE students SET parallel=?, class_name=? WHERE id_number=?')
    .run(parallel, className, req.params.id_number);
  res.json({ success: true });
});

// ?? Import teachers from Excel ?????????????????????????????????
app.post('/api/teachers/import', xlsxUpload.single('file'), (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  if (!req.file) return res.status(400).json({ error: 'קובץ חסר' });
  try {
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const teacherSheetName = wb.SheetNames.find((name) => /מורות|teachers?|teacher/i.test(String(name || '')));
    const ws = teacherSheetName
      ? wb.Sheets[teacherSheetName]
      : wb.Sheets[wb.SheetNames.find((name) => {
          const sheet = wb.Sheets[name];
          if (!sheet) return false;
          const values = Object.values(XLSX.utils.sheet_to_json(sheet, { defval: '' }) || [])
            .flatMap((row) => Object.values(row || {}))
            .map((value) => String(value ?? '').trim().toLowerCase());
          return values.some((value) =>
            value.includes('שם פרטי') ||
            value.includes('first name') ||
            value.includes('מייל') ||
            value.includes('email') ||
            value.includes('תפקיד')
          );
        })] || wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });

    const insert = db.prepare('INSERT OR IGNORE INTO teachers (name, subject, phone, email, id_number, teacher_code, specialization, active) VALUES (?, ?, ?, ?, ?, ?, ?, 1)');
    const update = db.prepare(`UPDATE teachers SET subject=COALESCE(?, subject), phone=COALESCE(?, phone), email=COALESCE(?, email),
      id_number=COALESCE(?, id_number), teacher_code=COALESCE(?, teacher_code), specialization=COALESCE(?, specialization) WHERE name=?`);

    const normalizeHeaderKey = (key) => String(key ?? '')
      .trim()
      .replace(/\uFEFF/g, '')
      .replace(/[\s\-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .toLowerCase();

    const normalizeRow = (row) => {
      const normalized = {};
      for (const [key, value] of Object.entries(row || {})) {
        normalized[normalizeHeaderKey(key)] = value;
      }
      return normalized;
    };

    const getValue = (row, aliases) => {
      const normalizedRow = normalizeRow(row);
      for (const alias of aliases) {
        const key = normalizeHeaderKey(alias);
        if (normalizedRow[key] !== undefined && normalizedRow[key] !== null && String(normalizedRow[key]).trim() !== '') {
          return normalizedRow[key];
        }
      }
      return '';
    };

    let imported = 0, skipped = 0;
    const entries = [];
    for (const row of rows) {
      const fullName = String(getValue(row, ['שם מלא', 'מורה', 'teacher', 'full name', 'fullname'])).trim().replace(/\s+/g, ' ');
      const firstName = String(getValue(row, ['שם פרטי', 'first name', 'firstname', 'first_name', 'שם', 'name'])).trim().replace(/\s+/g, ' ');
      const lastName = String(getValue(row, ['משפחה','שם משפחה', 'last name', 'lastname', 'last_name', 'שם משפחה מורה', 'family name'])).trim().replace(/\s+/g, ' ');
      const explicitFullName = fullName && /\s+/.test(fullName) ? fullName : '';
      const reconstructedName = [lastName, firstName].filter(Boolean).join(' ').trim();
      const name = explicitFullName || reconstructedName || fullName;

      if (!name) { skipped++; continue; }
      entries.push({
        name,
        subject: String(getValue(row, ['תפקיד', 'מקצוע', 'subject', 'role', 'תפקיד מורה'])).trim().replace(/\s+/g, ' ') || null,
        phone: String(getValue(row, ['טלפון', 'phone', 'מספר טלפון'])).trim() || null,
        email: String(getValue(row, ['מייל', 'email', 'אימייל', 'mail'])).trim() || null,
        idNumber: String(getValue(row, ['ת.ז.', 'ת.ז', 'תז', 'תעודת זהות', 'מספר זהות', 'מספר תעודת זהות', 'id number', 'id_number'])).trim() || null,
        teacherCode: String(getValue(row, ['קוד מורה', 'קוד של מורה', 'קוד', 'קודים', 'teacher code', 'teacher_code', 'code'])).trim() || null,
        specialization: String(getValue(row, ['התמחות', 'specialization', 'מגמה', 'תחום', 'מסלול'])).trim() || null
      });
    }

    const specializationContext = loadSpecializationContext(db);
    const checkedMappings = validateSpecializationMappings(req.body?.mappings, specializationContext);
    if (checkedMappings.error) return res.status(400).json({ error: checkedMappings.error });
    const { mappings } = checkedMappings;
    const unknown = collectUnknownSpecializations(entries, specializationContext, mappings);
    if (unknown.length) {
      return res.json({ needs_mapping: true, unknown, options: specializationContext.options });
    }

    const tx = db.transaction(() => {
      saveSpecializationAliases(db, mappings);
      for (const entry of entries) {
        const { name, subject, phone, email, idNumber, teacherCode } = entry;
        const { value: specialization } = resolveSpecializationField(entry.specialization, specializationContext, mappings);
        const existing = db.prepare('SELECT id FROM teachers WHERE name=?').get(name);
        if (existing) {
          update.run(subject, phone, email, idNumber, teacherCode, specialization, name);
          skipped++;
        } else {
          insert.run(name, subject, phone, email, idNumber, teacherCode, specialization);
          imported++;
        }
      }
    });
    tx();
    res.json({ imported, skipped });
  } catch (e) {
    res.status(400).json({ error: 'שגיאה בקריאת הקובץ: ' + (e instanceof Error ? e.message : String(e)) });
  }
});

// Add optional teacher columns if missing
const teacherCols = db.prepare('PRAGMA table_info(teachers)').all().map(c => c.name);
if (!teacherCols.includes('phone')) db.exec('ALTER TABLE teachers ADD COLUMN phone TEXT');
if (!teacherCols.includes('email')) db.exec('ALTER TABLE teachers ADD COLUMN email TEXT');
if (!teacherCols.includes('id_number')) db.exec('ALTER TABLE teachers ADD COLUMN id_number TEXT');
if (!teacherCols.includes('teacher_code')) db.exec('ALTER TABLE teachers ADD COLUMN teacher_code TEXT');

// ?? Import schedule from Excel ??????????????????????????????????
// Expected columns: מורה/teacher, שנה/year, מקבילה/parallel, יום/day, שעה_התחלה/start_time, שעה_סיום/end_time, מקצוע/subject
// day values: ראשון/1, שני/2 etc. or number 0-4
app.post('/api/schedule/import', xlsxUpload.single('file'), async (req, res) => {
  if (req.user.role !== 'admin' && req.user.role !== 'secretary') {
    return res.status(403).json({ error: 'הרשאה נדרשת' });
  }
  await ensureSchoolYearHolidays();
  if (!req.file) return res.status(400).json({ error: 'קובץ חסר' });
  const weekStart = String(req.body?.week_start || '').trim();
  if (!weekStart) return res.status(400).json({ error: 'week_start חסר' });

  const DAY_MAP = { 'ראשון': 0, 'שני': 1, 'שלישי': 2, 'רביעי': 3, 'חמישי': 4,
    'א': 0, 'ב': 1, 'ג': 2, 'ד': 3, 'ה': 4,
    '1': 0, '2': 1, '3': 2, '4': 3, '5': 4,
    '0': 0, 'sunday': 0, 'monday': 1, 'tuesday': 2, 'wednesday': 3, 'thursday': 4 };

  try {
    const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });

    let imported = 0, skipped = 0;
    const errors = [];

    const findImportedSlot = db.prepare(`
      SELECT id FROM schedule_slots
      WHERE teacher_id = ? AND class_year = ? AND class_parallel = ?
        AND day_of_week = ? AND start_time = ? AND week_start = ?
    `);
    const updateImportedSlot = db.prepare(`
      UPDATE schedule_slots SET end_time = ?, subject = ? WHERE id = ?
    `);
    const insertImportedSlot = db.prepare(`
      INSERT INTO schedule_slots (teacher_id, class_year, class_parallel, day_of_week, start_time, end_time, subject, week_start)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const tx = db.transaction(() => {
      for (const row of rows) {
        const teacherName = String(row['מורה'] || row['teacher'] || row['שם מורה'] || '').trim();
        const classYear   = String(row['שנה']   || row['year']   || row['כיתה שנה'] || '').trim();
        const classParallel = String(row['מקבילה'] || row['parallel'] || row['מס כיתה'] || row['מספר כיתה'] || '').trim();
        const dayRaw      = String(row['יום']    || row['day']    || '').trim().toLowerCase();
        const startTime   = String(row['שעה התחלה'] || row['שעה_התחלה'] || row['start_time'] || row['שעה'] || '').trim();
        const endTime     = String(row['שעה סיום'] || row['שעה_סיום'] || row['end_time'] || '').trim() || null;
        const subject     = String(row['מקצוע'] || row['subject'] || '').trim() || null;

        if (!teacherName || !classYear || !classParallel || !dayRaw || !startTime) {
          skipped++;
          continue;
        }

        const dayOfWeek = DAY_MAP[dayRaw] ?? DAY_MAP[dayRaw.replace('יום ', '')] ?? null;
        if (dayOfWeek === null || dayOfWeek === undefined) {
          errors.push(`שורה לא מוכרת: יום "${dayRaw}"`);
          skipped++;
          continue;
        }

        const schoolHoliday = schoolHolidayForDate(addDays(weekStart, dayOfWeek));
        if (schoolHoliday) {
          errors.push(`${classYear}${classParallel}: אין לימודים בחג ${schoolHoliday.title}`);
          skipped++;
          continue;
        }

        const availability = validateConfiguredKodeshSlot({
          class_year: classYear,
          day_of_week: dayOfWeek,
          start_time: startTime,
          end_time: endTime
        });
        if (!availability.valid) {
          errors.push(`${classYear}${classParallel}: ${availability.error}`);
          skipped++;
          continue;
        }

        let teacher = db.prepare('SELECT id FROM teachers WHERE name=?').get(teacherName);
        if (!teacher) {
          const r = db.prepare('INSERT INTO teachers (name, active) VALUES (?, 1)').run(teacherName);
          teacher = { id: r.lastInsertRowid };
        }

        const existing = findImportedSlot.get(teacher.id, classYear, classParallel, dayOfWeek, startTime, weekStart);
        const classConflict = findClassTimeConflict(db, {
          class_year: classYear,
          class_parallel: classParallel,
          day_of_week: dayOfWeek,
          start_time: startTime,
          end_time: endTime,
          week_start: weekStart,
          excludeId: existing?.id || 0
        });
        if (classConflict) {
          errors.push(`${classYear}${classParallel}: כבר קיים שיעור באותה שעה`);
          skipped++;
          continue;
        }
        if (existing) {
          updateImportedSlot.run(endTime, subject, existing.id);
        } else {
          insertImportedSlot.run(teacher.id, classYear, classParallel, dayOfWeek, startTime, endTime, subject, weekStart);
        }
        imported++;
      }
    });
    tx();
    res.json({ imported, skipped, errors: errors.slice(0, 10) });
  } catch (e) {
    res.status(400).json({ error: 'שגיאה בקריאת הקובץ: ' + (e instanceof Error ? e.message : String(e)) });
  }
});

// ?? Notifications ?????????????????????????????????????????????
// Returns a combined list of smart alerts across all modules
app.get('/api/notifications', (req, res) => {
  const today = new Date().toISOString().split('T')[0];
  const notifications = [];

  // 1. ציוד שחזרתו עברה (overdueLoans)
  const overdueLoans = db.prepare(`
    SELECT l.id, l.borrower_name, l.expected_return, e.name AS equipment_name
    FROM loans l
    JOIN equipment e ON e.id = l.equipment_id
    WHERE l.actual_return IS NULL
      AND l.loan_date <= ?
      AND l.expected_return < ?
      AND NOT (
        e.category = 'מצלמות אישיות' OR
        (e.category = 'ציוד צילום' AND e.subcategory = 'מצלמות אישיות')
      )
    ORDER BY l.expected_return ASC
    LIMIT 10
  `).all(today, today);
  for (const l of overdueLoans) {
    const days = Math.round((new Date(today) - new Date(l.expected_return)) / 86400000);
    notifications.push({
      id: `loan-overdue-${l.id}`,
      type: 'overdue',
      severity: days >= 3 ? 'danger' : 'warning',
      icon: '??',
      title: 'ציוד לא הוחזר',
      body: `${l.equipment_name} — ${l.borrower_name} (${days} ימי איחור)`,
      link: '/loans',
      created_at: l.expected_return,
    });
  }

  // 2. מבחנים שיש להם ברקודים שלא הודפסו (קוד הופק אבל ציון לא נרשם כלל)
  const examsWithUngraded = db.prepare(`
    SELECT e.id, e.name, e.exam_date,
      (SELECT COUNT(*) FROM exam_codes c WHERE c.exam_id = e.id) AS total_codes,
      (SELECT COUNT(*) FROM exam_codes c JOIN exam_grades g ON g.code = c.code WHERE c.exam_id = e.id) AS graded_count
    FROM exams e
    WHERE (SELECT COUNT(*) FROM exam_codes c WHERE c.exam_id = e.id) > 0
      AND (SELECT COUNT(*) FROM exam_codes c JOIN exam_grades g ON g.code = c.code WHERE c.exam_id = e.id) = 0
    ORDER BY e.exam_date DESC
    LIMIT 5
  `).all();
  for (const ex of examsWithUngraded) {
    notifications.push({
      id: `exam-ungraded-${ex.id}`,
      type: 'exam',
      severity: 'info',
      icon: '',
      title: 'ברקודים ממתינים לציון',
      body: `${ex.name} — ${ex.total_codes} ברקודים עדיין ללא ציון`,
      link: '/exams',
      created_at: ex.exam_date || today,
    });
  }

  // 3. בקשות גישה לדפים שלי שממתינות לאישור
  const pendingPageRequests = db.prepare(`
    SELECT COUNT(*) AS c
    FROM page_access_requests r
    JOIN personal_pages p ON p.id = r.page_id
    WHERE p.created_by = ? AND r.status = 'pending' AND r.seen_at IS NULL
  `).get(req.user.id);
  if (pendingPageRequests.c > 0) {
    notifications.push({
      id: 'page-requests-pending',
      type: 'pages',
      severity: 'info',
      icon: '??',
      title: 'בקשות גישה ממתינות',
      body: `${pendingPageRequests.c} בקשות גישה לדפים שלך ממתינות לאישור`,
      link: '/pages',
      created_at: today,
    });
  }

  // 4. הודעות שלא נקראו
  const unread = db.prepare(`
    SELECT COUNT(*) AS c FROM messages WHERE recipient_id = ? AND read_at IS NULL
  `).get(req.user.id);
  if (unread.c > 0) {
    notifications.push({
      id: 'messages-unread',
      type: 'messages',
      severity: 'info',
      icon: '??',
      title: 'הודעות שלא נקראו',
      body: `${unread.c} הודעות חדשות ממתינות לך`,
      link: '/messages',
      created_at: today,
    });
  }

  // 5. משימות שתאריך היעד שלהן עבר
  const overdueTasks = db.prepare(`
    SELECT COUNT(*) AS c FROM personal_tasks
    WHERE user_id = ? AND completed_at IS NULL AND due_date < ?
  `).get(req.user.id, today);
  if (overdueTasks.c > 0) {
    notifications.push({
      id: 'tasks-overdue',
      type: 'tasks',
      severity: 'warning',
      icon: '?',
      title: 'משימות שפג מועדן',
      body: `${overdueTasks.c} משימות שלא הושלמו עברו את תאריך היעד`,
      link: '/calendar/personal',
      created_at: today,
    });
  }

  // 6. Students with incomplete mandatory requirements are shown only when both areas are accessible
  const permissions = getUserPermissions(req.user.role);
  if (permissions.students?.view && permissions.tracks?.view) {
    const incompleteMandatory = db.prepare(`
      SELECT COUNT(DISTINCT s.id_number) AS c
      FROM students s
      JOIN tracks t ON (
        s.track LIKE '%' || t.name || '%'
      )
      JOIN track_requirements tr ON tr.track_id = t.id AND tr.required = 1
      LEFT JOIN student_requirements sr ON sr.id_number = s.id_number AND sr.requirement_id = tr.id
      WHERE sr.id_number IS NULL
        AND (tr.years IS NULL OR tr.years LIKE '%' || s.year || '%')
    `).get();
    if (incompleteMandatory.c > 0) {
      notifications.push({
        id: 'requirements-incomplete',
        type: 'requirements',
        severity: 'warning',
        icon: '??',
        title: 'דרישות חובה חסרות',
        body: `${incompleteMandatory.c} תלמידות עם דרישות חובה שלא הושלמו`,
        link: '/students',
        created_at: today,
      });
    }
  }

  // Sort by severity: danger first, then warning, then info
  const order = { danger: 0, warning: 1, info: 2 };
  notifications.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

  const notificationPermissions = {
    overdue: ['loans'],
    exam: ['exams'],
    pages: ['pages'],
    messages: ['messages'],
    tasks: ['messages'],
    requirements: ['students', 'tracks']
  };
  res.json(notifications.filter(notification =>
    notificationPermissions[notification.type]?.every(feature => permissions[feature]?.view)
  ));
});

// ?? Push Notifications ??????????????????????????????????????

// Get VAPID public key for client-side subscription
app.get('/api/push/vapid-public-key', (req, res) => {
  const key = process.env.VAPID_PUBLIC_KEY;
  if (!key) return res.status(503).json({ error: 'התראות לא מופעלות' });
  res.json({ publicKey: key });
});

// Save a push subscription
app.post('/api/push/subscribe', (req, res) => {
  try {
    const userAgent = req.headers['user-agent'] || null;
    saveSubscription(db, req.user.id, req.body, userAgent);
    res.json({ success: true });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// Remove a push subscription
app.post('/api/push/unsubscribe', (req, res) => {
  const { endpoint } = req.body;
  if (!endpoint) return res.status(400).json({ error: 'endpoint חסר' });
  removeSubscription(db, req.user.id, endpoint);
  res.json({ success: true });
});

// Get user's notification preferences
app.get('/api/push/preferences', (req, res) => {
  const prefs = getPreferences(db, req.user.id);
  res.json(prefs);
});

// Update notification preferences
app.put('/api/push/preferences', (req, res) => {
  const fields = [
    'enabled', 'tasks_due_today', 'tasks_due_soon', 'equipment_overdue',
    'equipment_due_soon', 'new_messages', 'page_access_requests', 'exam_tomorrow'
  ];
  const updates = [];
  const values = [];
  for (const field of fields) {
    if (req.body.hasOwnProperty(field)) {
      updates.push(`${field} = ?`);
      values.push(req.body[field] ? 1 : 0);
    }
  }
  if (!updates.length) return res.status(400).json({ error: 'אין שדות לעדכון' });
  
  values.push(req.user.id);
  db.prepare(`
    UPDATE notification_preferences
    SET ${updates.join(', ')}, updated_at = datetime('now')
    WHERE user_id = ?
  `).run(...values);
  
  const prefs = getPreferences(db, req.user.id);
  res.json(prefs);
});

// Get notification log
app.get('/api/push/log', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 50, 200);
  const log = getNotificationLog(db, req.user.id, limit);
  res.json(log);
});

// Mark notification as read
app.post('/api/push/log/:id/read', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id)) return res.status(400).json({ error: 'מזהה לא תקין' });
  markNotificationAsRead(db, id, req.user.id);
  res.json({ success: true });
});

// Get unread notification count
app.get('/api/push/unread-count', (req, res) => {
  const count = getUnreadCount(db, req.user.id);
  res.json({ count });
});

// Send a test notification (for testing)
app.post('/api/push/test', async (req, res) => {
  try {
    const result = await sendNotification(db, req.user.id, {
      type: 'test',
      title: 'התראת בדיקה',
      body: 'זו התראת בדיקה מהמערכת',
      url: '/'
    });
    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

const port = process.env.PORT || 3000;
let backupInProgress = false;
async function runBackup() {
  if (backupInProgress) return;
  backupInProgress = true;
  try {
    const result = await createBackup({ db, dataDir });
    if (result.created) console.log(`Daily backup created: ${result.path}`);
  } catch (error) {
    console.error('Daily backup failed:', error);
  } finally {
    backupInProgress = false;
  }
}
// בבדיקות אין גיבוי יומי — תזמון פעיל משאיר את התהליך פתוח והבדיקה לא מסתיימת
if (process.env.NODE_ENV !== 'test') {
  cron.schedule('0 2 * * *', runBackup, { timezone: 'Asia/Jerusalem' });
}

// העתקה אוטומטית של מערכת שעות — כל ראשון בשעה 03:00
// אם השבוע הנוכחי ריק, מעתיק מהשבוע הקודם (ומהשבועות שלפניו עד שמוצא מקור)
if (process.env.NODE_ENV !== 'test') {
  cron.schedule('0 3 * * 0', async () => {
    try {
      await ensureSchoolYearHolidays();
      const today = todayInIsrael();
      const throughDate = getSchoolYearEnd();
      if (today > throughDate) return; // מחוץ לשנת הלימודים
      const toWeek = getWeekStart(today);
      // חפש שבוע מקור — נסה עד 8 שבועות אחורה
      let fromWeek = null;
      for (let i = 1; i <= 8; i++) {
        const candidate = addDays(toWeek, -7 * i);
        const count = db.prepare('SELECT COUNT(*) AS c FROM schedule_slots WHERE week_start = ?').get(candidate);
        if (count.c > 0) { fromWeek = candidate; break; }
      }
      if (!fromWeek) return; // לא נמצא שבוע מקור
      const roomConflicts = [];
      const result = copyScheduleWeekIfEmpty(db, {
        fromWeek,
        toWeek,
        validateSlot: slot => validateConfiguredKodeshSlot(slot).valid,
        isSchoolHoliday: (week, day) => Boolean(schoolHolidayForDate(addDays(week, day))),
        createSeriesId: () => randomBytes(12).toString('hex'),
        onCopied: (newSlot, sourceId) => copyRoomOrCollect(sourceId, newSlot.id, roomConflicts)
      });
      if (result.reason === 'copied') {
        console.log(`[auto-copy] העתקת מערכת שעות מ-${fromWeek} ל-${toWeek}: ${result.copied} שיעורים`);
      }
      for (const c of roomConflicts) {
        console.warn(`[auto-copy] שיעור הועתק בלי חדר: ${c.date} ${c.start_time} ${c.subject || ''} כיתה ${c.class_year}${c.class_parallel} — חדר ${c.room_number}: ${c.reason}${c.taken_by ? ` (${c.taken_by})` : ''}`);
      }
    } catch (err) {
      console.error('[auto-copy] שגיאה בהעתקה אוטומטית של מערכת שעות:', err.message);
    }
  }, { timezone: 'Asia/Jerusalem' });
}

// Register push notification scheduled checks
if (process.env.NODE_ENV !== 'test') {
  registerScheduledChecks(db, cron.schedule.bind(cron), todayInIsrael);
}

const keyFile = path.join(certDirForCheck, 'key.pem');
const certFile = path.join(certDirForCheck, 'cert.pem');

if (require.main === module) {
  process.on('unhandledRejection', (reason, promise) => {
    console.error('Unhandled Rejection at:', promise, 'reason:', reason);
  });

  process.on('uncaughtException', (error) => {
    console.error('Uncaught Exception:', error);
    process.exit(1);
  });

  if (useHttps) {
    const httpsServer = require('https')
      .createServer({ key: fs.readFileSync(keyFile), cert: fs.readFileSync(certFile) }, app);
    // A plain-HTTP request on the HTTPS port is answered with a redirect to the same address over HTTPS
    httpsServer.on('tlsClientError', (err, tlsSocket) => {
      if (err.code !== 'ERR_SSL_HTTP_REQUEST') return;
      const socket = tlsSocket._parent || tlsSocket;
      if (socket.destroyed || !socket.writable) return;
      const address = String(socket.localAddress || 'localhost').replace(/^::ffff:/, '');
      const host = address.includes(':') ? `[${address}]` : address;
      socket.end(
        `HTTP/1.1 301 Moved Permanently\r\nLocation: https://${host}:${port}/\r\n` +
        'Content-Length: 0\r\nConnection: close\r\n\r\n'
      );
    });
    httpsServer.listen(port, () => console.log(`Backend running securely (HTTPS) on port ${port}; HTTP requests are redirected to HTTPS`));
  } else {
    app.listen(port, () => console.log(`Backend running on port ${port} (HTTP, not encrypted)`));
  }
}

// Seminar-specific startup work (the demo fills an empty database with made-up sample data)
if (process.env.NODE_ENV !== 'test') {
  seminarHooks.onReady?.({ db, baseDb, dataDir, uploadsDir, requirementFilesDir, cron });
}

module.exports = { app, db };
