// נתוני דוגמה לפרויקט הדמו. כל השמות, מספרי הזהות והטלפונים בדויים.
// בהפעלה הראשונה (מסד ריק) נטענים נתוני הדוגמה ונוצרת משתמשת מנהלת לדמו.
// resetDemoData מוחק את נתוני העבודה ומכניס אותם מחדש, יחסית לתאריך של היום.
const fs = require('fs');
const path = require('path');
const { randomBytes } = require('crypto');
const { hashPassword } = require('./auth-utils');

// שם המוסד שמופיע בנתוני הדוגמה ובאישורים
const DEMO_ORG_NAME = process.env.DEMO_ORG_NAME || require('./branding').getBranding().name;
// פרטי הכניסה לדמו. אפשר לשנות במשתני הסביבה DEMO_EMAIL ו-DEMO_PASSWORD
const DEMO_EMAIL = (process.env.DEMO_EMAIL || 'demo@demo.example').toLowerCase();
const DEMO_PASSWORD = process.env.DEMO_PASSWORD || 'DemoDemo2026';

function ensureDemoUser(db) {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO_EMAIL);
  if (existing) return existing.id;
  const { salt, hash } = hashPassword(DEMO_PASSWORD);
  return db.prepare(`INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
    VALUES (?, ?, ?, ?, 'admin', 1, ?)`).run('מנהלת (דמו)', DEMO_EMAIL, salt, hash, new Date().toISOString()).lastInsertRowid;
}
const { validateKodeshSlot, getPeriodAvailability } = require('./schedule-availability');

const DATA_TABLES = [
  'activity_log', 'approval_requests', 'approval_types', 'attendance_records', 'attendance_sessions',
  'color_prints', 'equipment_maintenance', 'exam_grades', 'exam_codes', 'exam_templates', 'exams',
  'fee_payment_charges', 'fee_payments', 'fee_charges', 'fees', 'loans', 'equipment',
  'message_attachments', 'message_reactions', 'task_shares', 'personal_tasks', 'messages',
  'notification_log', 'page_access_requests', 'personal_pages', 'page_topics',
  'payment_transactions', 'payment_sessions', 'payment_methods',
  'room_lesson_bookings', 'room_manual_bookings', 'schedule_change_log', 'schedule_room_defaults',
  'track_schedule_slots', 'schedule_slots', 'scheduled_wedding_status', 'staff_notes',
  'student_documents', 'student_notices', 'student_requirements', 'student_year_promotion_students',
  'student_year_promotions', 'students', 'teacher_computer_credentials', 'teachers',
  'track_requirements', 'tracks', 'uploaded_file_permissions', 'user_favorites', 'user_activity'
];

const FIRST = ['מירי', 'חני', 'שירה', 'רחל', 'לאה', 'אסתי', 'דבורה', 'טובי', 'שרה', 'רבקי',
  'נחמה', 'ברכה', 'מלכי', 'חיה', 'פנינה', 'הדסה', 'יהודית', 'מרים', 'בתיה', 'נעמי'];
// 40 שמות משפחה שונים: אין שתי תלמידות עם אותו שם משפחה
const FAMILY = ['כהן', 'לוי', 'פרידמן', 'גולדברג', 'רוזנברג', 'שטרן', 'וייס', 'קליין', 'ברגר', 'הורוביץ',
  'שפירא', 'פולק', 'גרוס', 'לנדאו', 'אדלר', 'רוט', 'זילבר', 'ויינברג', 'קפלן', 'מרקוביץ',
  'אלפרט', 'בלום', 'גרינברג', 'דויטש', 'הלפרין', 'וולך', 'זלמנוביץ', 'טננבוים', 'יעקובוביץ', 'כץ',
  'ליכטנשטיין', 'מנדלסון', 'נוימן', 'סגל', 'עוזר', 'פישר', 'צוקר', 'קורן', 'רבינוביץ', 'שולמן'];
const TRACKS = ['גרפיקה', 'הוראה', 'חינוך מיוחד', 'אדריכלות'];
const CITIES = ['ירושלים', 'בני ברק', 'בית שמש', 'מודיעין עילית', 'ביתר עילית', 'אלעד'];
const STREETS = ['רח\' הרב קוק', 'רח\' רבי עקיבא', 'רח\' חזון איש', 'רח\' הנביאים', 'רח\' דובב מישרים', 'רח\' בעל שם טוב'];

// מורות קודש (מערכת הכיתות) ומורות מסלולים (מערכת המסלולים). שמות המשפחה שונים משל התלמידות
const TEACHERS = [
  ['רבקה אהרונסון', 'תנ"ך'], ['לאה שטרנברג', 'הלכה'], ['מרים גוטמן', 'השקפה'], ['שרה וולף', 'פדגוגיה'],
  ['חנה ברוידא', 'פסיכולוגיה התפתחותית'], ['יהודית אורבך', 'אנגלית'], ['ברכה זלצמן', 'הבעה'], ['נחמה גרינפלד', 'היסטוריה']
];
const TRACK_TEACHERS = {
  'גרפיקה': [['אסתר לוינשטיין', ['גרפיקה ממוחשבת', 'טיפוגרפיה', 'עיצוב לוגו']], ['דבורה רייך', ['פוטושופ', 'עיצוב אריזות', 'תיק עבודות']]],
  'הוראה': [['פנינה שוורץ', ['דידקטיקה', 'הוראת קריאה', 'ניהול כיתה']], ['טובה ברנשטיין', ['פרקטיקום', 'הערכה ומדידה', 'הוראת חשבון']]],
  'חינוך מיוחד': [['גיטל אפשטיין', ['לקויות למידה', 'אבחון דידקטי', 'הוראה מתקנת']], ['שושנה פרנקל', ['התפתחות הילד', 'תוכנית חינוכית אישית', 'פרקטיקום']]],
  'אדריכלות': [['רחל הירשמן', ['שרטוט אדריכלי', 'AutoCAD', 'תולדות האדריכלות']], ['מלכה טייטלבאום', ['עיצוב פנים', 'הדמיות תלת ממד', 'פרויקט תכנון']]]
};
const TRACK_ROOMS = { 'גרפיקה': ['308', '310'], 'הוראה': ['305', '206'], 'חינוך מיוחד': ['306', '205'], 'אדריכלות': ['307', '309'] };
const CLASS_ROOMS = { 'ה1': '210', 'ה2': '209', 'ו1': '208', 'ו2': '207' };

const EQUIPMENT = [
  ['מצלמה Canon EOS R50', 'ציוד צילום', 'מצלמות', 40, 25], ['מצלמה Canon EOS R50', 'ציוד צילום', 'מצלמות', 40, 25],
  ['מצלמה Sony ZV-E10', 'ציוד צילום', 'מצלמות', 45, 25], ['עדשה 50mm f/1.8', 'ציוד צילום', 'עדשות', 15, 10],
  ['עדשה 18-55mm', 'ציוד צילום', 'עדשות', 15, 10], ['סט תאורה רכה', 'ציוד צילום', 'תאורה', 30, 15],
  ['פנס LED נטען', 'ציוד צילום', 'תאורה', 10, 5], ['מיקרופון דש אלחוטי', 'ציוד צילום', 'שמע', 20, 10],
  ['מיקרופון שוטגאן', 'ציוד צילום', 'שמע', 20, 10], ['חצובה Manfrotto', 'ציוד צילום', 'חצובות', 10, 5],
  ['חצובה Manfrotto', 'ציוד צילום', 'חצובות', 10, 5], ['מייצב גימבל', 'ציוד צילום', 'גימבל', 35, 20],
  ['מחשב נייד Dell Latitude', 'מחשבים ניידים', 'מחשב נייד', 0, 0], ['מחשב נייד Dell Latitude', 'מחשבים ניידים', 'מחשב נייד', 0, 0],
  ['מחשב נייד Lenovo ThinkPad', 'מחשבים ניידים', 'מחשב נייד', 0, 0], ['מחשב נייד Lenovo ThinkPad', 'מחשבים ניידים', 'מחשב נייד', 0, 0]
];

function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function israeliId(base) {
  const digits = String(base).padStart(8, '0').slice(-8).split('').map(Number);
  const sum = digits.reduce((acc, d, i) => {
    const v = d * ((i % 2) + 1);
    return acc + (v > 9 ? v - 9 : v);
  }, 0);
  return digits.join('') + String((10 - (sum % 10)) % 10);
}

function israelToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

function addDays(date, days) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// מזיז תאריך שנופל בשישי או בשבת ליום חול סמוך (שישי לחמישי, שבת לראשון)
function weekdayDate(date) {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (dow === 5) return addDays(date, -1);
  if (dow === 6) return addDays(date, 1);
  return date;
}

function weekStart(date) {
  const d = new Date(`${date}T12:00:00Z`);
  return addDays(date, -d.getUTCDay());
}

function approxHebrewYear(date) {
  const [y, m] = date.split('-').map(Number);
  return y + 3760 + (m >= 9 ? 1 : 0);
}

function tableExists(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
}

function clearDir(dir) {
  if (!dir || !fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isFile()) fs.rmSync(full, { force: true });
  }
}

function ensureStaffUser(db, name, email, role) {
  const row = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (row) return row.id;
  const { salt, hash } = hashPassword(randomBytes(24).toString('hex'));
  return db.prepare(`INSERT INTO users (name, email, password_salt, password_hash, role, active, created_at)
    VALUES (?, ?, ?, ?, ?, 1, ?)`).run(name, email, salt, hash, role, new Date().toISOString()).lastInsertRowid;
}

function seed(db, today) {
  const rand = seededRandom(Number(today.replace(/-/g, '')));
  const pick = list => list[Math.floor(rand() * list.length)];
  const nowIso = new Date().toISOString();
  const thisWeek = weekStart(today);
  const todayDow = new Date(`${today}T12:00:00Z`).getUTCDay();

  // משתמשות
  const demoId = ensureDemoUser(db);
  const secretaryId = ensureStaffUser(db, 'שרה מזרחי', 'secretary@demo.example', 'secretary');
  const laborantId = ensureStaffUser(db, 'אסתי גולד', 'lab@demo.example', 'laborant');

  // מסלולים ודרישות
  const trackIds = {};
  const insTrack = db.prepare('INSERT INTO tracks (name) VALUES (?)');
  for (const t of TRACKS) trackIds[t] = insTrack.run(t).lastInsertRowid;
  const insReq = db.prepare('INSERT INTO track_requirements (track_id, title, required, sort_order, requires_file) VALUES (?, ?, 1, ?, ?)');
  const reqIds = [];
  for (const t of TRACKS) {
    reqIds.push(insReq.run(trackIds[t], 'טופס הרשמה', 1, 0).lastInsertRowid);
    reqIds.push(insReq.run(trackIds[t], 'צילום תעודת זהות', 2, 0).lastInsertRowid);
    reqIds.push(insReq.run(trackIds[t], 'אישור רפואי', 3, 0).lastInsertRowid);
  }

  // תלמידות: שנים ה' ו-ו', שתי מקבילות בכל שנה, 10 תלמידות בכל כיתה
  const classes = [['ה', '1'], ['ה', '2'], ['ו', '1'], ['ו', '2']];
  const insStudent = db.prepare(`INSERT INTO students
    (id_number, name, phone, track, year, birth_date, address, class_name, parallel, marital_status, extra_data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '{}')`);
  const students = [];
  let n = 0;
  for (const [year, parallel] of classes) {
    for (let i = 0; i < 10; i++) {
      const first = FIRST[(n * 7) % FIRST.length];
      const family = FAMILY[n];
      const idNumber = israeliId(31000000 + n * 7919);
      const track = TRACKS[(n + (year === 'ו' ? 1 : 0)) % TRACKS.length];
      const birthYear = year === 'ה' ? 2007 : 2006;
      const birth = `${birthYear}-${String(1 + (n % 12)).padStart(2, '0')}-${String(1 + (n * 5) % 28).padStart(2, '0')}`;
      const phone = `05${pick(['0', '2', '3', '4', '7'])}-${String(4100000 + n * 37193).slice(0, 7)}`;
      const address = `${pick(STREETS)} ${1 + Math.floor(rand() * 60)}, ${pick(CITIES)}`;
      const married = 'רווקה';
      insStudent.run(idNumber, `${family} ${first}`, phone, track, year, birth, address, year, parallel, married);
      students.push({ idNumber, name: `${family} ${first}`, phone, track, year, parallel });
      n++;
    }
  }
  // היום הולדת של תלמידה אחת היום — כדי שתופיע ברכה בדף הבית
  db.prepare('UPDATE students SET birth_date = ? WHERE id_number = ?')
    .run(`2007-${today.slice(5)}`, students[3].idNumber);
  // ימי הולדת בשבועיים הקרובים, ללוח השנה ולשמחות
  [[9, 2, 2006], [17, 4, 2007], [24, 6, 2006], [33, 9, 2006], [38, 12, 2006]].forEach(([i, offset, y]) => {
    db.prepare('UPDATE students SET birth_date = ? WHERE id_number = ?').run(`${y}-${addDays(today, offset).slice(5)}`, students[i].idNumber);
  });

  // בוגרות: מחזורים 2021-2025, עם שנת סיום לפי העלאת השנה, כתובת עדכנית ושם אחרי החתונה
  const GRADUATES = [
    ['אברמוביץ', 'נחמה', 2021, 'גרפיקה', 'ויסברג'], ['ברקוביץ', 'פייגי', 2021, 'הוראה', 'שטיינר'],
    ['דרוק', 'יהודית', 2021, 'חינוך מיוחד', 'רבינשטיין'], ['ווגל', 'מלכי', 2022, 'אדריכלות', 'גרונם'],
    ['זיסר', 'רחלי', 2022, 'גרפיקה', null], ['חזן', 'בתיה', 2022, 'הוראה', 'מושקוביץ'],
    ['טייכמן', 'גיטי', 2023, 'חינוך מיוחד', 'אורבך'], ['יונגר', 'שולמית', 2023, 'אדריכלות', null],
    ['לרנר', 'אסתר', 2023, 'גרפיקה', 'קרליבך'], ['מילר', 'הדסה', 2024, 'הוראה', 'זוננפלד'],
    ['נחמני', 'צירל', 2024, 'חינוך מיוחד', null], ['סולומון', 'ברכה', 2024, 'אדריכלות', 'פוגל'],
    ['אייזנבך', 'חיה', 2025, 'גרפיקה', null], ['בירנבוים', 'מרים', 2025, 'הוראה', 'ליפשיץ'],
    ['גלזר', 'יוכבד', 2025, 'חינוך מיוחד', null],
  ];
  const insPromotion = db.prepare('INSERT INTO student_year_promotions (created_at) VALUES (?)');
  const insPromoted = db.prepare(`INSERT INTO student_year_promotion_students
    (promotion_id, id_number, previous_year, promoted_year) VALUES (?, ?, 'ו', 'בוגרות')`);
  const insGraduate = db.prepare(`INSERT INTO students
    (id_number, name, phone, track, year, birth_date, address, class_name, parallel, marital_status, married_name, personal_phone, graduate_address, extra_data)
    VALUES (?, ?, ?, ?, 'בוגרות', ?, ?, NULL, NULL, ?, ?, ?, ?, ?)`);
  const promotionIds = {};
  GRADUATES.forEach(([family, first, gradYear, track, marriedName], i) => {
    if (!promotionIds[gradYear]) promotionIds[gradYear] = insPromotion.run(`${gradYear}-07-15 10:00:00`).lastInsertRowid;
    const idNumber = israeliId(32000000 + i * 6007);
    const birth = `${gradYear - 20}-${String(1 + (i * 5) % 12).padStart(2, '0')}-${String(1 + (i * 11) % 28).padStart(2, '0')}`;
    const phone = `02-${String(5300000 + i * 41237).slice(0, 7)}`;
    const personal = `05${['2', '3', '4', '7'][i % 4]}-${String(7600000 + i * 52361).slice(0, 7)}`;
    const parents = `${pick(STREETS)} ${1 + Math.floor(rand() * 60)}, ${pick(CITIES)}`;
    const current = `${pick(STREETS)} ${1 + Math.floor(rand() * 60)}, ${pick(CITIES)}`;
    const extra = JSON.stringify({ 'נייד אבא': `05${['0', '2', '4'][i % 3]}-${String(4400000 + i * 31337).slice(0, 7)}`, 'נייד אמא': `05${['3', '7', '8'][i % 3]}-${String(6100000 + i * 27191).slice(0, 7)}` });
    insGraduate.run(idNumber, `${family} ${first}`, phone, track, birth, parents,
      marriedName ? 'נשואה' : 'רווקה', marriedName ? `${marriedName} ${first}` : null, personal, current, extra);
    insPromoted.run(promotionIds[gradYear], idNumber);
  });

  // שמחות: נשואות, ומאורסות עם תאריך חתונה קרוב
  const hasEngagement = db.prepare("SELECT 1 FROM pragma_table_info('students') WHERE name = 'engagement_date'").get();
  const setWedding = db.prepare(`UPDATE students SET marital_status = ?, wedding_date = ?, wedding_venue = ?, married_name = ?${hasEngagement ? ', engagement_date = ?' : ''} WHERE id_number = ?`);
  const weddings = [
    [21, 'נשואה', -40, 'אולמי הדוגמה, ירושלים', 'ברגמן', -120],
    [27, 'נשואה', -12, 'אולם השמחות, בני ברק', 'גלבוע', -95],
    [12, 'מאורסת', 9, 'היכל הדוגמה, ירושלים', null, -60],
    [30, 'מאורסת', 23, 'אולמי שמחת עולם, בית שמש', null, -45],
    [35, 'מאורסת', 41, 'אולם הדוגמה, מודיעין עילית', null, -20],
    [6, 'מאורסת', 64, 'אולמי הגן, אלעד', null, -7]
  ];
  for (const [i, status, offset, venue, marriedName, engaged] of weddings) {
    const weddingDate = weekdayDate(addDays(today, offset));
    const args = [status, weddingDate, venue, marriedName];
    if (hasEngagement) args.push(weekdayDate(addDays(today, engaged)));
    setWedding.run(...args, students[i].idNumber);
    if (status === 'מאורסת' && tableExists(db, 'scheduled_wedding_status')) {
      db.prepare('INSERT OR REPLACE INTO scheduled_wedding_status (id_number, wedding_date) VALUES (?, ?)').run(students[i].idNumber, weddingDate);
    }
  }

  const insStudentReq = db.prepare('INSERT INTO student_requirements (id_number, requirement_id, completed_at, completed_by) VALUES (?, ?, ?, ?)');
  for (const s of students) {
    const base = TRACKS.indexOf(s.track) * 3;
    for (let r = 0; r < 3; r++) {
      if (rand() < 0.75) insStudentReq.run(s.idNumber, reqIds[base + r], `${addDays(today, -20)} 10:00:00`, 'שרה מזרחי');
    }
  }

  // מורות
  const insTeacher = db.prepare(`INSERT INTO teachers (name, subject, specialization, phone, email, active)
    VALUES (?, ?, ?, ?, ?, 1)`);
  const teacherIds = TEACHERS.map(([name, subject], i) =>
    insTeacher.run(name, subject, '', `052-76${String(10000 + i * 731).slice(0, 5)}`, `teacher${i + 1}@demo.example`).lastInsertRowid);
  const trackTeacherIds = {};
  let tn = TEACHERS.length;
  for (const track of TRACKS) {
    trackTeacherIds[track] = TRACK_TEACHERS[track].map(([name, subjects]) => {
      tn++;
      return insTeacher.run(name, subjects[0], track, `052-76${String(10000 + tn * 731).slice(0, 5)}`, `teacher${tn}@demo.example`).lastInsertRowid;
    });
  }

  // מערכת שעות: שבוע קודם, נוכחי והבא
  const periods = db.prepare('SELECT start_time, end_time FROM lesson_periods WHERE is_break = 0 ORDER BY start_time').all();
  const insSlot = db.prepare(`INSERT INTO schedule_slots
    (teacher_id, class_year, class_parallel, day_of_week, start_time, end_time, subject, week_start, series_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const slotsToday = [];
  for (let w = -4; w <= 8; w++) {
    const offset = w * 7;
    const ws = addDays(thisWeek, offset);
    classes.forEach(([year, parallel], c) => {
      for (let day = 0; day <= 4; day++) {
        let first = true;
        periods.forEach((p, k) => {
          if (!validateKodeshSlot({ class_year: year, day_of_week: day, start_time: p.start_time, end_time: p.end_time }).valid) return;
          // ארבע כיתות באותה שעה מקבלות ארבע מורות שונות
          const t = (day * 3 + k + c * 2) % teacherIds.length;
          const id = insSlot.run(teacherIds[t], year, parallel, day, p.start_time, p.end_time, TEACHERS[t][1], ws,
            `demo-${c}-${day}-${k}`).lastInsertRowid;
          const isFirst = first;
          first = false;
          if (!isFirst) return;
          if (offset === 0) slotsToday.push({ id, day, year, parallel, teacherId: teacherIds[t], subject: TEACHERS[t][1], start: p.start_time });
        });
      }
    });
  }

  // מערכת שעות למסלולים: כל שעה פנויה מקודש בכל יום, לכל מסלול ושנה
  if (tableExists(db, 'track_schedule_slots')) {
    const allPeriods = db.prepare('SELECT name, start_time, end_time FROM lesson_periods WHERE is_break = 0 ORDER BY start_time').all();
    const insTrackSlot = db.prepare(`INSERT INTO track_schedule_slots
      (track_id, study_year, teacher_id, day_of_week, period_name, start_time, end_time, subject, room_number, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    const roomExists = db.prepare('SELECT 1 FROM rooms WHERE number = ?');
    for (const track of TRACKS) {
      ['ה', 'ו'].forEach((studyYear, y) => {
        const [, subjects] = TRACK_TEACHERS[track][y];
        const room = TRACK_ROOMS[track][y];
        let lesson = 0;
        for (let day = 0; day <= 4; day++) {
          for (const [pi, p] of allPeriods.entries()) {
            if (getPeriodAvailability(studyYear, day, p) !== 'track') continue;
            // שעה שחופפת לשעה הבאה אחריה לא משובצת, כדי שלא יופיעו שני שיעורים זה על זה
            const next = allPeriods[pi + 1];
            if (next && p.end_time > next.start_time) continue;
            const subject = subjects[Math.floor(lesson / 2) % subjects.length];
            lesson++;
            insTrackSlot.run(trackIds[track], studyYear, trackTeacherIds[track][y], day, p.name, p.start_time, p.end_time,
              subject, roomExists.get(room) ? room : null, null);
          }
        }
      });
    }
  }
  if (tableExists(db, 'schedule_room_defaults')) {
    const roomExists = db.prepare('SELECT 1 FROM rooms WHERE number = ?');
    const insDefault = db.prepare(`INSERT OR REPLACE INTO schedule_room_defaults
      (kind, class_year, class_parallel, track_id, study_year, room_number) VALUES (?, ?, ?, ?, ?, ?)`);
    for (const [year, parallel] of classes) {
      const room = CLASS_ROOMS[year + parallel];
      if (roomExists.get(room)) insDefault.run('class', year, parallel, 0, '', room);
    }
    for (const track of TRACKS) {
      ['ה', 'ו'].forEach((studyYear, y) => {
        const room = TRACK_ROOMS[track][y];
        if (roomExists.get(room)) insDefault.run('track', '', '', trackIds[track], studyYear, room);
      });
    }
  }

  // נוכחות: לימים שכבר עברו השבוע
  const insSession = db.prepare(`INSERT INTO attendance_sessions
    (slot_id, teacher_id, class_year, class_parallel, lesson_date, subject, start_time, locked, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insRecord = db.prepare('INSERT INTO attendance_records (session_id, id_number, status, recorded_by) VALUES (?, ?, ?, ?)');
  for (const slot of slotsToday) {
    if (slot.day >= Math.min(todayDow, 5)) continue;
    const date = addDays(thisWeek, slot.day);
    const sessionId = insSession.run(slot.id, slot.teacherId, slot.year, slot.parallel, date, slot.subject, slot.start, 1, demoId).lastInsertRowid;
    for (const s of students.filter(st => st.year === slot.year && st.parallel === slot.parallel)) {
      const r = rand();
      insRecord.run(sessionId, s.idNumber, r < 0.86 ? 'present' : r < 0.94 ? 'late' : 'absent', demoId);
    }
  }

  // מבחנים וציונים
  const insExam = db.prepare('INSERT INTO exams (name, track, year, exam_date, start_time, end_time, subject) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const insCode = db.prepare('INSERT INTO exam_codes (code, exam_id, id_number) VALUES (?, ?, ?)');
  const insGrade = db.prepare('INSERT INTO exam_grades (code, grade, graded_by) VALUES (?, ?, ?)');
  const exams = [
    ['מבחן אמצע — תנ"ך', null, 'ה', -12, 'תנ"ך'], ['מבחן הלכה — שבת', null, 'ו', -8, 'הלכה'],
    ['מבחן פדגוגיה', 'הוראה', 'ה', -3, 'פדגוגיה'], ['מבחן מעשי — גרפיקה ממוחשבת', 'גרפיקה', 'ו', 6, 'גרפיקה ממוחשבת']
  ];
  for (const [name, track, year, offset, subject] of exams) {
    const examId = insExam.run(name, track, year, weekdayDate(addDays(today, offset)), '09:00', '10:30', subject).lastInsertRowid;
    for (const s of students.filter(st => st.year === year && (!track || st.track === track))) {
      const code = `EX${examId}-${s.idNumber}`;
      insCode.run(code, examId, s.idNumber);
      if (offset < 0 && rand() < 0.92) insGrade.run(code, 70 + Math.round(rand() * 30), demoId);
    }
  }

  // ציוד, השאלות ותחזוקה
  const insEquip = db.prepare(`INSERT INTO equipment (barcode, name, category, subcategory, description, rental_price_per_day, overdue_price_per_day, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`);
  const equipIds = EQUIPMENT.map(([name, cat, sub, rent, overdue], i) =>
    insEquip.run(`SG-${1001 + i}`, name, cat, sub, 'פריט לדוגמה', rent, overdue, nowIso).lastInsertRowid);
  const insLoan = db.prepare(`INSERT INTO loans
    (equipment_id, borrower_name, borrower_phone, borrower_id_number, loan_date, expected_return, actual_return, notes, loan_type, price_per_day, payment_status, track)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const loanRows = [
    [0, 2, -2, 3, null, 'loan', 0], [3, 5, -1, 2, null, 'loan', 0], [7, 8, -6, -2, null, 'loan', 0],
    [5, 11, -3, 2, null, 'rental', 30], [12, 14, -30, 120, null, 'loan', 0],
    [1, 20, -15, -12, -12, 'loan', 0], [9, 23, -10, -8, -7, 'loan', 0], [2, 27, -20, -17, -17, 'rental', 45],
    [11, 31, -9, -7, -6, 'loan', 0], [8, 35, -5, -4, -4, 'loan', 0]
  ];
  for (const [e, s, from, to, returned, type, price] of loanRows) {
    const st = students[s];
    insLoan.run(equipIds[e], st.name, st.phone, st.idNumber, addDays(today, from), addDays(today, to),
      returned === null ? null : addDays(today, returned), '', type, price, type === 'rental' ? (returned === null ? 'pending' : 'paid') : 'none', st.track);
  }
  if (tableExists(db, 'equipment_maintenance')) {
    db.prepare(`INSERT INTO equipment_maintenance (equipment_id, description, status, reported_by, reported_at, updated_at)
      VALUES (?, ?, 'open', ?, ?, ?)`).run(equipIds[4], 'שריטה קלה בזכוכית הקדמית, לבדוק לפני השאלה', laborantId, nowIso, nowIso);
  }

  // לוח שנה
  const insEvent = db.prepare(`INSERT INTO calendar_events
    (title, event_date, hebrew_year, category, source_sheet, created_at, notes, all_day, start_time, end_time, class_scope, class_year)
    VALUES (?, ?, ?, ?, 'נתוני דוגמה', ?, ?, ?, ?, ?, ?, ?)`);
  const events = [
    ['ישיבת צוות חודשית', 1, 'כללי', '', 0, '14:00', '15:30', 'none', null],
    ['אסיפת הורים — שנה ה\'', 4, 'אירוע', 'באולם הגדול', 0, '19:30', '21:30', 'year', 'ה'],
    ['יום עיון: הכנה לפרקטיקום', 8, 'אירוע', '', 1, null, null, 'year', 'ו'],
    ['הגשת עבודות גמר', 13, 'מבחנים', '', 1, null, null, 'all', null],
    ['כנס מורות', -4, 'כללי', '', 0, '16:00', '18:00', 'none', null]
  ];
  for (const [title, offset, cat, notes, allDay, start, end, scope, year] of events) {
    const date = weekdayDate(addDays(today, offset));
    insEvent.run(title, date, approxHebrewYear(date), cat, nowIso, notes, allDay, start, end, scope, year);
  }

  // אישורים
  const org = DEMO_ORG_NAME;
  const insType = db.prepare('INSERT INTO approval_types (name, template, signature, type) VALUES (?, ?, ?, ?)');
  const typeIds = [
    insType.run('אישור לימודים', `לכל המעוניין,\n\nהריני לאשר כי התלמידה {{שם}}, ת.ז. {{תז}},\nלומדת כתלמידה מן המניין ב${org}\nבשנת הלימודים {{שנה}}, במסלול {{מסלול}}.\n\nבברכה,\nההנהלה`, 'principal', 'regular').lastInsertRowid,
    insType.run('אישור נוכחות', `לכל המעוניין,\n\nהנני לאשר שהתלמידה {{שם}}\nמספר זהות: {{תז}}\nלומדת ב${org}\nבשנת הלימודים {{שנה}}.`, 'secretary', 'regular').lastInsertRowid,
    insType.run('אישור כללי', `לכל המעוניין,\n\nהריני לאשר כי {{שם}}, ת.ז. {{תז}},\nהיא תלמידה ב${org} בשנת הלימודים {{שנה}}.\n\nבברכה,\nההנהלה`, 'secretary', 'regular').lastInsertRowid,
    insType.run('אישור רווקה', `מוסד לימודים: ${org}\nשנת לימודים: {{שנה}}\n\nמאשרים בזאת כי הגב' {{שם}}, ת.ז. {{תז}},\nילידת {{תאריך לידה}}, המתגוררת ב{{כתובת}},\nהינה תלמידה במוסדנו במסלול {{מסלול}}\nולמיטב ידיעתנו הינה רווקה.`, 'principal', 'single').lastInsertRowid
  ];
  const insApproval = db.prepare(`INSERT INTO approval_requests (approval_type_id, student_id_number, requester_note, status, created_by)
    VALUES (?, ?, ?, ?, ?)`);
  insApproval.run(typeIds[0], students[1].idNumber, 'לצורך הגשה לביטוח לאומי', 'pending', secretaryId);
  insApproval.run(typeIds[1], students[12].idNumber, '', 'pending', secretaryId);
  insApproval.run(typeIds[0], students[25].idNumber, 'לצורך מלגה', 'approved', secretaryId);
  // עוד בקשות במצבים שונים, כדי שבקיוסק יופיעו "האישורים שלי"
  [[0, 1, 'issued', 'להגשה לקופת חולים'], [2, 0, 'pending', 'בקשה מהקיוסק · סיבה: להגשה למלגה'], [5, 1, 'approved', 'לצורך הנחה בתחבורה'],
   [8, 3, 'issued', ''], [14, 0, 'rejected', 'נדרש אישור מההורים'], [19, 1, 'pending', 'בקשה מהקיוסק · סיבה: למקום העבודה'],
   [22, 0, 'issued', 'להגשה לביטוח לאומי'], [28, 3, 'pending', 'בקשה מהקיוסק · אישור מבוקש: אישור על השתתפות בסיור · סיבה: לבית הספר של אחי'],
   [33, 1, 'approved', ''], [37, 0, 'pending', 'לצורך מלגה']].forEach(([i, t, status, note]) => {
    insApproval.run(typeIds[t], students[i].idNumber, note, status, secretaryId);
  });

  // תשלומי תלמידות
  if (tableExists(db, 'fees')) {
    const feeId = db.prepare('INSERT INTO fees (title, description, amount_agorot, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('פרקטיקום — שנה ה\'', 'השתתפות בהוצאות הפרקטיקום', 35000, demoId, nowIso).lastInsertRowid;
    const tripId = db.prepare('INSERT INTO fees (title, description, amount_agorot, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('סיור לימודי', 'סיור לימודי לכל התלמידות', 12000, demoId, nowIso).lastInsertRowid;
    const studentRowIds = new Map(db.prepare('SELECT id, id_number FROM students').all().map(r => [r.id_number, r.id]));
    const insCharge = db.prepare('INSERT INTO fee_charges (fee_id, student_id, amount_agorot, created_at) VALUES (?, ?, ?, ?)');
    const insPay = db.prepare(`INSERT INTO fee_payments (charge_id, amount_agorot, method, paid_at, note, created_by, created_at)
      VALUES (?, ?, ?, ?, '', ?, ?)`);
    for (const s of students) {
      const sid = studentRowIds.get(s.idNumber);
      for (const [fid, amount] of s.year === 'ה' ? [[feeId, 35000], [tripId, 12000]] : [[tripId, 12000]]) {
        const chargeId = insCharge.run(fid, sid, amount, nowIso).lastInsertRowid;
        const r = rand();
        if (r < 0.55) insPay.run(chargeId, amount, pick(['cash', 'check', 'transfer']), addDays(today, -5), demoId, nowIso);
        else if (r < 0.75) insPay.run(chargeId, Math.round(amount / 2), 'cash', addDays(today, -3), demoId, nowIso);
      }
    }
  }

  // הודעות ומשימות
  const insMsg = db.prepare('INSERT INTO messages (sender_id, recipient_id, body, created_at, read_at) VALUES (?, ?, ?, ?, ?)');
  const ago = h => new Date(Date.now() - h * 3600 * 1000).toISOString();
  insMsg.run(secretaryId, demoId, 'בוקר טוב! רשימת התלמידות שטרם הגישו אישור רפואי מוכנה במסך הדוחות.', ago(3), null);
  insMsg.run(laborantId, demoId, 'עדשה SG-1005 בבדיקה, סימנתי אותה בתחזוקה. היא לא תהיה זמינה להשאלה עד שתתוקן.', ago(26), ago(20));
  insMsg.run(demoId, secretaryId, 'תודה רבה, אעבור על הרשימה עוד היום.', ago(2), ago(1));
  const insTask = db.prepare('INSERT INTO personal_tasks (user_id, title, due_date, created_at, visibility) VALUES (?, ?, ?, ?, ?)');
  insTask.run(demoId, 'להכין דפי נוכחות לשבוע הבא', addDays(today, 1), nowIso, 'private');
  insTask.run(demoId, 'לאשר בקשות לאישורי לימודים', today, nowIso, 'private');
  insTask.run(demoId, 'לעדכן את לוח המבחנים לסוף הסמסטר', addDays(today, 3), nowIso, 'private');

  // דפים: חלק פרטיים וחלק ציבוריים
  if (tableExists(db, 'page_topics') && tableExists(db, 'personal_pages')) {
    const insTopic = db.prepare('INSERT INTO page_topics (name, created_by) VALUES (?, ?)');
    const insPage = db.prepare('INSERT INTO personal_pages (topic_id, title, body, visibility, created_by) VALUES (?, ?, ?, ?, ?)');
    const topics = {
      'נהלים': insTopic.run('נהלים', demoId).lastInsertRowid,
      'מזכירות': insTopic.run('מזכירות', secretaryId).lastInsertRowid,
      'ציוד': insTopic.run('ציוד', laborantId).lastInsertRowid,
      'אירועים': insTopic.run('אירועים', demoId).lastInsertRowid
    };
    const pages = [
      ['נהלים', 'נוהל איחורים', 'תלמידה שמאחרת יותר מ-10 דקות נרשמת כמאחרת.\nשלושה איחורים בחודש נחשבים כהיעדרות אחת.\nבמקרים מיוחדים יש לפנות לרכזת המסלול.', 'public', demoId],
      ['נהלים', 'נוהל יציאה באמצע היום', 'יציאה באמצע היום רק עם פתק חתום מהמזכירות.\nהמזכירות מעדכנת את המורה של השיעור הבא.', 'public', demoId],
      ['נהלים', 'סדר עדיפויות לישיבת הנהלה', '1. סיכום מבחני אמצע\n2. תכנון יום העיון\n3. תקציב ציוד לשנה הבאה', 'private', demoId],
      ['מזכירות', 'שעות קבלה במזכירות', 'ימים א\'-ה\': 08:00 עד 14:00\nיום ו\': סגור\nבקשות לאישורים מטופלות תוך שלושה ימי עבודה.', 'public', secretaryId],
      ['מזכירות', 'טלפונים חשובים', 'הסעות: 00-0000001\nתחזוקה: 00-0000002\nמחשוב: 00-0000003', 'private', secretaryId],
      ['ציוד', 'הוראות השאלת מצלמה', 'בודקים שהסוללה טעונה ושיש כרטיס זיכרון.\nמחזירים את המצלמה בתיק המקורי.\nאיחור בהחזרה מחויב לפי המחירון.', 'public', laborantId],
      ['ציוד', 'רשימת ציוד להזמנה', 'שתי חצובות נוספות\nסוללות למיקרופונים\nכרטיסי זיכרון 64GB', 'private', laborantId],
      ['אירועים', 'תוכנית יום העיון', '09:00 התכנסות\n09:30 הרצאה פותחת\n11:00 סדנאות לפי מסלולים\n13:00 סיכום', 'public', demoId],
      ['אירועים', 'רעיונות למסיבת סיום', 'הצגה של שנה ו\'\nתערוכת עבודות גמר\nמצגת תמונות מהשנה', 'private', demoId]
    ];
    for (const [topic, title, body, visibility, by] of pages) insPage.run(topics[topic], title, body, visibility, by);
  }

  // לוח מודעות אישי לתלמידות
  if (tableExists(db, 'student_notices')) {
    const insNotice = db.prepare(`INSERT INTO student_notices (id_number, title, body, notice_date, visibility, created_by)
      VALUES (?, ?, ?, ?, ?, ?)`);
    const notices = [
      ['תזכורת: הגשת עבודה', 'יש להגיש את העבודה בתנ"ך עד יום חמישי.', 'student'],
      ['מזל טוב!', 'ברכות חמות לרגל האירוסין. כל הצוות שמח בשמחתך.', 'all'],
      ['חסר אישור רפואי', 'נא להביא אישור רפואי למזכירות עד סוף החודש.', 'student'],
      ['פגישה עם היועצת', 'נקבעה פגישה עם היועצת ביום שלישי בשעה 12:30.', 'student'],
      ['כל הכבוד!', 'ציון מצוין במבחן הפדגוגיה. המשיכי כך!', 'all'],
      ['מעקב צוות', 'לשים לב לעומס לקראת תקופת המבחנים.', 'staff'],
      ['השאלת ציוד', 'המצלמה שהושאלה צריכה לחזור עד מחר.', 'student'],
      ['תשלום פרקטיקום', 'נותרה יתרה לתשלום עבור הפרקטיקום.', 'student']
    ];
    // לכל תלמידה יש לפחות מודעה אחת, ולמאורסות גם ברכת מזל טוב
    const engaged = new Set(weddings.filter(w => w[1] === 'מאורסת').map(w => w[0]));
    const regular = notices.filter((_, k) => k !== 1);
    students.forEach((st, i) => {
      const first = regular[i % regular.length];
      insNotice.run(st.idNumber, first[0], first[1], addDays(today, -(i % 6)), first[2], i % 2 ? secretaryId : demoId);
      if (i % 3 === 0) {
        const second = regular[(i + 3) % regular.length];
        insNotice.run(st.idNumber, second[0], second[1], addDays(today, -((i % 4) + 7)), second[2], demoId);
      }
      if (engaged.has(i)) insNotice.run(st.idNumber, notices[1][0], notices[1][1], addDays(today, -2), notices[1][2], demoId);
    });
  }
}

// הגנה: איפוס הדמו מוחק נתונים, ולכן היא פועלת רק על מסד שסומן כמסד דמו
function markedAsDemo(db) {
  db.exec('CREATE TABLE IF NOT EXISTS demo_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  return Boolean(db.prepare("SELECT 1 FROM demo_meta WHERE key = 'demo_database'").get());
}

function resetDemoData(db, { uploadsDir, requirementFilesDir, today = israelToday() } = {}) {
  if (!markedAsDemo(db)) throw new Error('המסד אינו מסומן כמסד דמו — האיפוס בוטל');
  const existing = DATA_TABLES.filter(t => tableExists(db, t));
  db.pragma('foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const t of existing) db.prepare(`DELETE FROM "${t}"`).run();
      db.prepare("DELETE FROM calendar_events WHERE source_sheet <> 'חגים אוטומטיים'").run();
      const seqTables = existing.map(t => `'${t}'`).join(',');
      if (tableExists(db, 'sqlite_sequence')) db.prepare(`DELETE FROM sqlite_sequence WHERE name IN (${seqTables})`).run();
      seed(db, today);
    })();
  } finally {
    db.pragma('foreign_keys = ON');
  }
  clearDir(uploadsDir);
  clearDir(requirementFilesDir);
}

function seedIfEmpty(db, dirs) {
  const count = db.prepare('SELECT COUNT(*) AS c FROM students').get().c;
  if (!markedAsDemo(db)) {
    const ownerEmail = (process.env.DEMO_OWNER_EMAIL || 'owner@demo.example').trim().toLowerCase();
    const realUsers = db.prepare("SELECT COUNT(*) AS c FROM users WHERE email NOT LIKE '%@demo.example' AND lower(email) <> ?").get(ownerEmail).c;
    if (count > 0 || realUsers > 0) {
      throw new Error('נמצאו במסד נתונים אמיתיים. פרויקט הדמו טוען נתוני דוגמה רק למסד ריק בתיקייה נפרדת (STUDIO_DATA_DIR).');
    }
    db.prepare("INSERT INTO demo_meta (key, value) VALUES ('demo_database', ?)").run(new Date().toISOString());
  }
  if (count === 0) {
    resetDemoData(db, dirs);
    return true;
  }
  return false;
}

module.exports = { resetDemoData, seedIfEmpty, israeliId, markedAsDemo, DEMO_EMAIL, DEMO_PASSWORD };
