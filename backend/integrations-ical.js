/**
 * iCalendar (.ics) export integration
 * Allows exporting events to Google Calendar, Apple Calendar, Outlook etc.
 */
const { orgDisplayName } = require('./demo-mode');

function formatICSDate(dateStr, timeStr = null, allDay = false) {
  if (allDay || !timeStr) {
    // All-day event: format as YYYYMMDD
    return dateStr.replace(/-/g, '');
  }
  // Datetime event: format as YYYYMMDDTHHMMSS
  const time = timeStr.replace(':', '') + '00';
  return `${dateStr.replace(/-/g, '')}T${time}00`;
}

function escapeICSText(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '');
}

function foldLine(line) {
  // RFC 5545: lines over 75 chars should be folded
  if (line.length <= 75) return line;
  const chunks = [];
  let current = line;
  while (current.length > 75) {
    chunks.push(current.slice(0, 75));
    current = ' ' + current.slice(75);
  }
  chunks.push(current);
  return chunks.join('\r\n');
}

function buildICSEvent({ uid, summary, description, location, dtstart, dtend, allDay, created, url }) {
  const lines = [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `SUMMARY:${escapeICSText(summary)}`,
  ];

  if (allDay) {
    lines.push(`DTSTART;VALUE=DATE:${dtstart}`);
    lines.push(`DTEND;VALUE=DATE:${dtend || dtstart}`);
  } else {
    lines.push(`DTSTART:${dtstart}`);
    if (dtend) lines.push(`DTEND:${dtend}`);
  }

  if (description) lines.push(`DESCRIPTION:${escapeICSText(description)}`);
  if (location) lines.push(`LOCATION:${escapeICSText(location)}`);
  if (url) lines.push(`URL:${escapeICSText(url)}`);
  if (created) lines.push(`CREATED:${created}`);
  lines.push(`DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`);
  lines.push('END:VEVENT');

  return lines.map(foldLine).join('\r\n');
}

function buildICS(calendarName, events) {
  const header = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Studio Gear//Studio Gear Calendar//HE',
    `X-WR-CALNAME:${escapeICSText(calendarName)}`,
    'X-WR-TIMEZONE:Asia/Jerusalem',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Jerusalem',
    'BEGIN:STANDARD',
    'TZNAME:IST',
    'DTSTART:19701025T020000',
    'TZOFFSETFROM:+0300',
    'TZOFFSETTO:+0200',
    'END:STANDARD',
    'BEGIN:DAYLIGHT',
    'TZNAME:IDT',
    'DTSTART:19700327T020000',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0300',
    'END:DAYLIGHT',
    'END:VTIMEZONE',
  ].join('\r\n');

  const footer = 'END:VCALENDAR';

  const eventStrings = events.map(e => buildICSEvent(e));
  return `${header}\r\n${eventStrings.join('\r\n')}\r\n${footer}`;
}

function registerICalRoutes(app, db, { authenticate }) {
  // Export calendar events as .ics
  app.get('/api/integrations/calendar.ics', authenticate, (req, res) => {
    const { from, to, category } = req.query;
    
    const conditions = ['1=1'];
    const params = [];
    if (from) { conditions.push('event_date >= ?'); params.push(String(from)); }
    if (to) { conditions.push('event_date <= ?'); params.push(String(to)); }
    if (category) { conditions.push('category = ?'); params.push(String(category)); }

    const events = db.prepare(`
      SELECT * FROM calendar_events
      WHERE ${conditions.join(' AND ')}
      ORDER BY event_date ASC
    `).all(...params);

    const icsEvents = events.map(e => ({
      uid: `calendar-${e.id}@studiogear`,
      summary: e.title,
      description: e.notes || '',
      dtstart: formatICSDate(e.event_date, e.start_time, e.all_day || !e.start_time),
      dtend: e.end_time
        ? formatICSDate(e.event_date, e.end_time, false)
        : formatICSDate(e.event_date, null, true),
      allDay: Boolean(e.all_day || !e.start_time),
      created: e.created_at ? e.created_at.replace(/[-:T]/g, '').split('.')[0] + 'Z' : null,
    }));

    const ics = buildICS(`לוח שנה - ${orgDisplayName('סמינר גור ירושלים')}`, icsEvents);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="calendar.ics"');
    res.send(ics);
  });

  // Export exams as .ics
  app.get('/api/integrations/exams.ics', authenticate, (req, res) => {
    const { year, track } = req.query;
    
    const conditions = ['exam_date IS NOT NULL'];
    const params = [];
    if (year) { conditions.push('year = ?'); params.push(String(year)); }
    if (track) { conditions.push('track LIKE ?'); params.push(`%${track}%`); }

    const exams = db.prepare(`
      SELECT * FROM exams
      WHERE ${conditions.join(' AND ')}
      ORDER BY exam_date ASC
    `).all(...params);

    const icsEvents = exams.map(e => ({
      uid: `exam-${e.id}@studiogear`,
      summary: `מבחן: ${e.name}${e.track ? ` (${e.track})` : ''}`,
      description: `מסלול: ${e.track || 'לא צוין'}\nשנה: ${e.year || 'לא צוינה'}`,
      dtstart: formatICSDate(e.exam_date, e.start_time, !e.start_time),
      dtend: e.end_time
        ? formatICSDate(e.exam_date, e.end_time, false)
        : formatICSDate(e.exam_date, null, true),
      allDay: !e.start_time,
    }));

    const ics = buildICS(`מבחנים - ${orgDisplayName('סמינר גור ירושלים')}`, icsEvents);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="exams.ics"');
    res.send(ics);
  });

  // Export equipment loans/returns as .ics
  app.get('/api/integrations/loans.ics', authenticate, (req, res) => {
    const loans = db.prepare(`
      SELECT l.*, e.name AS equipment_name
      FROM loans l
      JOIN equipment e ON e.id = l.equipment_id
      WHERE l.actual_return IS NULL
      ORDER BY l.expected_return ASC
      LIMIT 200
    `).all();

    const icsEvents = loans.map(l => ({
      uid: `loan-return-${l.id}@studiogear`,
      summary: `החזרת ציוד: ${l.equipment_name}`,
      description: `שואל/ת: ${l.borrower_name}${l.notes ? '\n' + l.notes : ''}`,
      dtstart: formatICSDate(l.expected_return, null, true),
      dtend: formatICSDate(l.expected_return, null, true),
      allDay: true,
    }));

    const ics = buildICS(`החזרות ציוד - ${orgDisplayName('סמינר גור ירושלים')}`, icsEvents);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="loans.ics"');
    res.send(ics);
  });

  // List available export options
  app.get('/api/integrations', authenticate, (req, res) => {
    res.json([
      {
        id: 'calendar',
        name: 'לוח שנה',
        description: 'ייצוא אירועי לוח השנה לגוגל קלנדר, אאוטלוק ועוד',
        url: '/api/integrations/calendar.ics',
        icon: '📅'
      },
      {
        id: 'exams',
        name: 'מבחנים',
        description: 'ייצוא מועדי מבחנים ללוח שנה',
        url: '/api/integrations/exams.ics',
        icon: '📝'
      },
      {
        id: 'loans',
        name: 'החזרות ציוד',
        description: 'ייצוא מועדי החזרת ציוד ללוח שנה',
        url: '/api/integrations/loans.ics',
        icon: '📦'
      }
    ]);
  });
}

module.exports = { registerICalRoutes };
