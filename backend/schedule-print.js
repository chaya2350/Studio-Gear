// נתונים להדפסת מערכות: לפי מורה, לפי חדר ולפי יום — ושליחת מערכת אישית למורות במייל.
//
// שיעורי כיתות (schedule_slots) שמורים לכל שבוע בנפרד; שיעורי מסלולים (track_schedule_slots)
// חוזרים כל שבוע. החדר של שיעור כיתה הוא השיבוץ שלו (room_lesson_bookings), ואם אין —
// החדר הקבוע של הכיתה ממפת החדרים.

const { calendarEventAffectsLesson } = require('./calendar-event-schedule');

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function hasTable(db, name) {
  return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(name));
}

/** יום ראשון של השבוע שבו נמצא התאריך (YYYY-MM-DD) */
function weekStartOf(date) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function isValidDate(value) {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * כל השיעורים של שבוע אחד, בצורה אחידה.
 * classLabel(year, parallel) → "יג1"
 */
function collectWeekLessons(db, weekStart, { classLabel = (y, p) => `${y}${p}` } = {}) {
  const lessons = [];

  if (hasTable(db, 'schedule_slots')) {
    const hasBookings = hasTable(db, 'room_lesson_bookings');
    const hasDefaults = hasTable(db, 'schedule_room_defaults');
    const rows = db.prepare(`
      SELECT s.id, s.teacher_id, t.name AS teacher_name, t.email AS teacher_email,
        s.class_year, s.class_parallel, s.day_of_week, s.start_time, s.end_time, s.subject,
        ${hasBookings ? 'b.room_number' : 'NULL'} AS booked_room,
        ${hasDefaults ? 'd.room_number' : 'NULL'} AS default_room
      FROM schedule_slots s
      JOIN teachers t ON t.id = s.teacher_id
      ${hasBookings ? 'LEFT JOIN room_lesson_bookings b ON b.slot_id = s.id' : ''}
      ${hasDefaults ? `LEFT JOIN schedule_room_defaults d ON d.kind = 'class'
        AND d.class_year = s.class_year AND d.class_parallel = s.class_parallel` : ''}
      WHERE s.week_start = ?
    `).all(weekStart);
    for (const row of rows) {
      lessons.push({
        key: `class-${row.id}`,
        kind: 'class',
        teacher_id: row.teacher_id,
        teacher_name: row.teacher_name,
        teacher_email: row.teacher_email || null,
        group: classLabel(row.class_year, row.class_parallel) || `${row.class_year}${row.class_parallel}`,
        class_year: row.class_year,
        class_parallel: row.class_parallel,
        day_of_week: Number(row.day_of_week),
        start_time: row.start_time,
        end_time: row.end_time || '',
        subject: row.subject || '',
        room_number: row.booked_room || row.default_room || null,
      });
    }
  }

  if (hasTable(db, 'track_schedule_slots')) {
    const rows = db.prepare(`
      SELECT s.id, s.teacher_id, t.name AS teacher_name, t.email AS teacher_email,
        tr.name AS track_name, s.study_year, s.day_of_week, s.start_time, s.end_time,
        s.subject, s.period_name, s.room_number
      FROM track_schedule_slots s
      JOIN teachers t ON t.id = s.teacher_id
      JOIN tracks tr ON tr.id = s.track_id
    `).all();
    for (const row of rows) {
      lessons.push({
        key: `track-${row.id}`,
        kind: 'track',
        teacher_id: row.teacher_id,
        teacher_name: row.teacher_name,
        teacher_email: row.teacher_email || null,
        group: `${row.track_name} · שנה ${row.study_year}׳`,
        track_name: row.track_name,
        study_year: row.study_year,
        day_of_week: Number(row.day_of_week),
        start_time: row.start_time,
        end_time: row.end_time || '',
        subject: row.subject || row.period_name || '',
        room_number: row.room_number || null,
      });
    }
  }

  // הזמנות חדר ידניות שחוזרות כל שבוע (מתאריך ההתחלה שלהן)
  if (hasTable(db, 'room_manual_bookings')) {
    const rows = db.prepare('SELECT id, room_number, title, start_date, day_of_week, start_time, end_time FROM room_manual_bookings').all();
    for (const row of rows) {
      const day = Number(row.day_of_week);
      if (row.start_date > addDays(weekStart, day)) continue;
      lessons.push({
        key: `manual-${row.id}`,
        kind: 'manual',
        teacher_id: null,
        teacher_name: '',
        teacher_email: null,
        group: row.title,
        day_of_week: day,
        start_time: row.start_time,
        end_time: row.end_time,
        subject: '',
        room_number: row.room_number,
      });
    }
  }

  return lessons.sort((a, b) =>
    a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time) ||
    String(a.room_number || '').localeCompare(String(b.room_number || ''), 'he', { numeric: true }) ||
    a.group.localeCompare(b.group, 'he'));
}

function buildPrintData(db, weekStart, options) {
  const lessons = collectWeekLessons(db, weekStart, options);
  const rooms = hasTable(db, 'rooms')
    ? db.prepare('SELECT number, name, floor FROM rooms ORDER BY floor DESC, number').all()
    : [];
  const periods = hasTable(db, 'lesson_periods')
    ? db.prepare('SELECT name, start_time, end_time FROM lesson_periods WHERE is_break = 0 ORDER BY start_time').all()
    : [];
  const teacherIds = [...new Set(lessons.map(l => l.teacher_id).filter(id => id != null))];
  const teachers = teacherIds.length
    ? db.prepare(`SELECT id, name, email, subject FROM teachers WHERE id IN (${teacherIds.map(() => '?').join(',')})`)
      .all(...teacherIds)
      .sort((a, b) => a.name.localeCompare(b.name, 'he'))
    : [];
  // לא מחזירים את המייל בתוך כל שיעור — הוא נמצא ברשימת המורות
  const cleanLessons = lessons.map(({ teacher_email, ...rest }) => rest);
  return {
    week_start: weekStart,
    week_end: addDays(weekStart, 4),
    days: [0, 1, 2, 3, 4].map(day => ({ day, name: DAY_NAMES[day], date: addDays(weekStart, day) })),
    lessons: cleanLessons,
    rooms,
    periods,
    teachers,
  };
}

// ── לוח רוחבי ליום אחד ─────────────────────────────────────────────

/**
 * כל מה שקורה ביום אחד: שיעורי כיתות, שיעורי מסלולים ושיבוצי חדרים ידניים,
 * עם סימון שיעורים שבוטלו (חופשה, או אירוע ידני בלוח השנה שחל על הכיתה בשעה הזו),
 * ואירועי לוח השנה של אותו יום.
 */
function buildDayBoard(db, date, options = {}) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  const weekStart = weekStartOf(date);
  const hasEvents = hasTable(db, 'calendar_events');
  const events = hasEvents ? db.prepare(`
    SELECT id, title, category, all_day, start_time, end_time, class_scope, class_year, class_parallel,
      is_school_holiday, source_sheet
    FROM calendar_events WHERE event_date = ?
    ORDER BY all_day DESC, start_time, title
  `).all(date) : [];
  const holiday = events.find(e => e.is_school_holiday) || null;
  // כמו במפת החדרים: רק אירועים שהוזנו ידנית מבטלים שיעורים
  const cancellingEvents = events.filter(e => e.source_sheet === 'ידני' && e.class_scope !== 'none');

  const lessons = collectWeekLessons(db, weekStart, options)
    .filter(l => l.day_of_week === day)
    .map(({ teacher_email, ...lesson }) => {
      let cancelled = false;
      if (lesson.kind !== 'manual' && holiday) cancelled = true;
      if (lesson.kind === 'class' && !cancelled) {
        cancelled = cancellingEvents.some(e => calendarEventAffectsLesson(
          { ...e, event_date: date }, date, lesson.class_year, lesson.class_parallel, lesson.start_time, lesson.end_time
        ));
      }
      return { ...lesson, cancelled };
    });

  const periods = hasTable(db, 'lesson_periods')
    ? db.prepare('SELECT name, start_time, end_time, is_break FROM lesson_periods ORDER BY start_time').all()
    : [];
  const rooms = hasTable(db, 'rooms')
    ? db.prepare('SELECT number, name, floor FROM rooms ORDER BY floor DESC, number').all()
    : [];
  return {
    date,
    day_of_week: day,
    day_name: DAY_NAMES[day],
    week_start: weekStart,
    holiday: holiday ? holiday.title : null,
    events: events.filter(e => !e.is_school_holiday).map(({ source_sheet, is_school_holiday, ...e }) => e),
    lessons,
    periods,
    rooms,
  };
}

// ── מייל ──────────────────────────────────────────────────────────────

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function formatDateHe(date) {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

/** תוכן המייל למורה אחת: { subject, text, html } */
function buildTeacherEmail(teacher, lessons, weekStart, roomNames = {}) {
  const mine = lessons.filter(l => l.teacher_id === teacher.id && l.kind !== 'manual');
  const roomText = l => (l.room_number ? `חדר ${l.room_number}${roomNames[l.room_number] ? ` (${roomNames[l.room_number]})` : ''}` : 'חדר לא שובץ');
  const timeText = l => (l.end_time ? `${l.start_time}–${l.end_time}` : l.start_time);
  const subject = `המערכת השבועית שלך – שבוע ${formatDateHe(weekStart)}`;

  const days = [0, 1, 2, 3, 4].map(day => ({ day, lessons: mine.filter(l => l.day_of_week === day) }))
    .filter(d => d.lessons.length);

  const textLines = [`שלום ${teacher.name},`, '', `להלן המערכת השבועית שלך (שבוע ${formatDateHe(weekStart)}):`, ''];
  for (const d of days) {
    textLines.push(`יום ${DAY_NAMES[d.day]}:`);
    for (const l of d.lessons) {
      textLines.push(`  ${timeText(l)}  ${l.group}${l.subject ? ` · ${l.subject}` : ''} · ${roomText(l)}`);
    }
    textLines.push('');
  }
  textLines.push('בהצלחה!');

  const rows = days.map(d => d.lessons.map((l, i) => `
      <tr>
        ${i === 0 ? `<td rowspan="${d.lessons.length}" style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold;background:#f1f5f9;vertical-align:top">${DAY_NAMES[d.day]}</td>` : ''}
        <td style="padding:6px 10px;border:1px solid #cbd5e1;direction:ltr;text-align:right;white-space:nowrap">${escapeHtml(timeText(l))}</td>
        <td style="padding:6px 10px;border:1px solid #cbd5e1">${escapeHtml(l.group)}</td>
        <td style="padding:6px 10px;border:1px solid #cbd5e1">${escapeHtml(l.subject)}</td>
        <td style="padding:6px 10px;border:1px solid #cbd5e1;font-weight:bold">${escapeHtml(roomText(l))}</td>
      </tr>`).join('')).join('');

  const html = `<!doctype html><html dir="rtl" lang="he"><body style="font-family:Arial,sans-serif;direction:rtl;text-align:right;color:#0f172a">
  <p>שלום ${escapeHtml(teacher.name)},</p>
  <p>להלן המערכת השבועית שלך (שבוע ${escapeHtml(formatDateHe(weekStart))}):</p>
  <table style="border-collapse:collapse;font-size:14px">
    <thead><tr style="background:#e2e8f0">
      <th style="padding:6px 10px;border:1px solid #cbd5e1">יום</th>
      <th style="padding:6px 10px;border:1px solid #cbd5e1">שעה</th>
      <th style="padding:6px 10px;border:1px solid #cbd5e1">כיתה / מסלול</th>
      <th style="padding:6px 10px;border:1px solid #cbd5e1">מקצוע</th>
      <th style="padding:6px 10px;border:1px solid #cbd5e1">חדר</th>
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <p>בהצלחה!</p>
</body></html>`;

  return { subject, text: textLines.join('\n'), html, lessonCount: mine.length };
}

/** הגדרות SMTP ממשתני סביבה; null אם לא הוגדרו */
function smtpConfigFromEnv(env = process.env) {
  const host = String(env.SMTP_HOST || '').trim();
  const from = String(env.SMTP_FROM || env.SMTP_USER || '').trim();
  if (!host || !from) return null;
  const port = Number(env.SMTP_PORT || 587);
  return {
    host,
    port,
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS || '' } : undefined,
    from,
  };
}

/**
 * שולח לכל מורה את המערכת שלה. transport: אובייקט עם sendMail (nodemailer).
 * מחזיר { sent: [...], skipped: [...], failed: [...] }
 */
async function emailTeacherSchedules({ db, weekStart, teacherIds = null, transport, from, classLabel }) {
  const data = buildPrintData(db, weekStart, { classLabel });
  const roomNames = Object.fromEntries(data.rooms.map(r => [r.number, r.name]));
  const wanted = teacherIds ? new Set(teacherIds) : null;
  const result = { sent: [], skipped: [], failed: [] };
  for (const teacher of data.teachers) {
    if (wanted && !wanted.has(teacher.id)) continue;
    const email = String(teacher.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      result.skipped.push({ id: teacher.id, name: teacher.name, reason: 'אין כתובת מייל תקינה' });
      continue;
    }
    const message = buildTeacherEmail(teacher, data.lessons, weekStart, roomNames);
    if (!message.lessonCount) {
      result.skipped.push({ id: teacher.id, name: teacher.name, reason: 'אין שיעורים בשבוע זה' });
      continue;
    }
    try {
      await transport.sendMail({ from, to: email, subject: message.subject, text: message.text, html: message.html });
      result.sent.push({ id: teacher.id, name: teacher.name, email });
    } catch (error) {
      result.failed.push({ id: teacher.id, name: teacher.name, reason: String(error?.message || error).slice(0, 200) });
    }
  }
  return result;
}

module.exports = {
  DAY_NAMES,
  weekStartOf,
  isValidDate,
  collectWeekLessons,
  buildPrintData,
  buildDayBoard,
  buildTeacherEmail,
  smtpConfigFromEnv,
  emailTeacherSchedules,
};
