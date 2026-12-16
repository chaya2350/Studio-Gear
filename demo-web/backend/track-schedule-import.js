const XLSX = require('xlsx');
const { normalizeTrackSpecialization, teacherMatchesTrack } = require('./track-schedule');
const { validTime } = require('./room-bookings');

const DAY_NAMES = new Map([['ראשון', 0], ['שני', 1], ['שלישי', 2], ['רביעי', 3], ['חמישי', 4], ['שישי', 5]]);
const YEAR_BY_SHEET_LABEL = new Map([['א', 'ה'], ['ב', 'ו'], ['ה', 'ה'], ['ו', 'ו']]);
const TEACHER_PREFIX = /^(?:הגב|גב|גברת|המורה|מורה|הרב|ר)['׳’"״]?\.?\s+/;
const RANGE = /^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/;
const LONE_TIME = /^\d{1,2}:\d{2}$/;
const DEFAULT_LESSON_MINUTES = 60;
const DAY_LABELS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];

class RollbackPreview extends Error {}

function cleanCell(value) {
  return String(value ?? '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();
}

function pad(hours, minutes) {
  return `${String(hours).padStart(2, '0')}:${minutes}`;
}

function cleanTeacherName(text) {
  return text.replace(TEACHER_PREFIX, '').replace(/\([^)]*\)/g, '')
    .replace(/["'׳״]/g, '').replace(/\s+/g, ' ').trim();
}

function teacherKey(name) {
  return cleanTeacherName(name).replace(/[\s.\-]/g, '').toLocaleLowerCase('he');
}

function roomNumberFrom(text) {
  return /(\d{3})/.exec(text || '')?.[1] || null;
}

function parseLesson(cells) {
  const teacherIndex = cells.findIndex(cell => TEACHER_PREFIX.test(`${cell} `));
  if (teacherIndex < 0) return { error: 'לא זוהה שם מורה' };
  const teacherName = cleanTeacherName(cells[teacherIndex]);
  if (!teacherName) return { error: 'שם המורה ריק' };
  return {
    teacherName,
    subject: cells.slice(0, teacherIndex).join(' ').slice(0, 120) || null,
    roomText: cells.slice(teacherIndex + 1).join(' ')
  };
}

function sheetStudyYear(matrix) {
  for (const row of matrix.slice(0, 6)) {
    for (const cell of row) {
      const match = /שנה\s*([אבהו])['׳"״]?/.exec(cleanCell(cell));
      if (match) return YEAR_BY_SHEET_LABEL.get(match[1]);
    }
  }
  return null;
}

function parseSheet(matrix, sheetName) {
  const warnings = [];
  const lessons = [];
  const rows = matrix.map(row => row.map(cleanCell));
  const dayRows = [];
  rows.forEach((row, index) => {
    const first = row.find(Boolean);
    const match = first && /^יום\s+(\S+)/.exec(first);
    if (match && DAY_NAMES.has(match[1]) && row.filter(Boolean).length === 1) {
      dayRows.push({ index, day: DAY_NAMES.get(match[1]), label: match[1] });
    }
  });

  dayRows.forEach((dayRow, position) => {
    if (dayRow.day > 4) {
      warnings.push(`יום ${dayRow.label} לא נתמך במערכת המסלולים ולכן דולג (גיליון ${sheetName})`);
      return;
    }
    const end = dayRows[position + 1]?.index ?? rows.length;
    const section = rows.slice(dayRow.index + 1, end);
    const headerOffset = section.findIndex(row => row.filter(Boolean).length >= 3 && !row.some(cell => RANGE.test(cell)));
    if (headerOffset < 0) return;
    const header = section[headerOffset];
    const body = section.slice(headerOffset + 1);

    header.forEach((trackName, col) => {
      if (!trackName) return;
      let current = null;
      const finish = () => {
        if (!current) return;
        const where = `${trackName}, יום ${dayRow.label}, ${current.label}`;
        const parsed = parseLesson(current.cells);
        if (parsed.error) warnings.push(`דולג: ${parsed.error} (${where}: ${current.cells.join(' / ')})`);
        else lessons.push({ trackName, day: dayRow.day, start: current.start, end: current.end, ...parsed });
        current = null;
      };
      for (const row of body) {
        const cell = row[col] || '';
        const range = RANGE.exec(cell);
        if (range) {
          finish();
          let start = pad(Number(range[1]), range[2]);
          let endTime = pad(Number(range[3]), range[4]);
          if (endTime < start) [start, endTime] = [endTime, start];
          current = { start, end: endTime, label: cell, cells: [] };
        } else if (LONE_TIME.test(cell)) {
          finish();
          const [hours, minutes] = cell.split(':').map(Number);
          const endMinutes = Math.min(hours * 60 + minutes + DEFAULT_LESSON_MINUTES, 23 * 60 + 59);
          current = {
            start: pad(hours, String(minutes).padStart(2, '0')),
            end: pad(Math.floor(endMinutes / 60), String(endMinutes % 60).padStart(2, '0')),
            label: cell, cells: []
          };
        } else if (cell && current) {
          current.cells.push(cell);
        }
      }
      finish();
    });
  });
  return { lessons, warnings };
}

function parseTrackScheduleWorkbook(buffer, fallbackYear = null) {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const sheets = [];
  const warnings = [];
  for (const name of workbook.SheetNames) {
    const matrix = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, defval: '', raw: false });
    const studyYear = sheetStudyYear(matrix) || fallbackYear;
    const parsed = parseSheet(matrix, name);
    if (!parsed.lessons.length) {
      warnings.push(...parsed.warnings);
      continue;
    }
    if (!studyYear) {
      throw new Error(`לא זוהתה שנת לימוד בגיליון "${name}". יש לציין "שנה א'" או "שנה ב'" בכותרת הגיליון`);
    }
    warnings.push(...parsed.warnings);
    sheets.push({ studyYear, lessons: parsed.lessons });
  }
  if (!sheets.length) throw new Error('לא נמצאו שיעורים בקובץ');
  return { sheets, warnings };
}

function findTeacher(teachers, cleanName, trackNames) {
  const key = teacherKey(cleanName);
  const exact = teachers.filter(teacher => teacherKey(teacher.name) === key);
  if (exact.length === 1) return exact[0];
  const tokens = cleanName.replace(/\./g, ' ').split(' ').filter(token => token.length > 1);
  const partial = !tokens.length ? [] : exact.length ? exact : teachers.filter(teacher => {
    const words = teacher.name.replace(/["'׳״]/g, '').split(/\s+/);
    return tokens.every(token => words.includes(token));
  });
  if (partial.length === 1) return partial[0];
  const byTrack = partial.filter(teacher => teacherMatchesTrack(teacher.specialization, trackNames));
  return byTrack.length === 1 ? byTrack[0] : null;
}

function importTrackSchedule(db, parsed, { dryRun = false, userId = null, trackMap = {}, teacherMap = {} } = {}) {
  const summary = {
    dry_run: dryRun, lessons: 0, removed: 0, applied: false, teachers_created: [],
    unresolved_tracks: [], unresolved_teachers: [],
    years: [], warnings: [...parsed.warnings]
  };
  const periods = db.prepare('SELECT name, start_time, end_time FROM lesson_periods WHERE is_break = 0').all();
  const usableRooms = new Set(db.prepare('SELECT number FROM rooms WHERE usable = 1').all().map(room => room.number));
  const tracks = db.prepare('SELECT id, name FROM tracks WHERE merged_into IS NULL').all();
  const mergedAliases = db.prepare('SELECT name, merged_into FROM tracks WHERE merged_into IS NOT NULL').all();
  const teachers = db.prepare('SELECT id, name, specialization FROM teachers WHERE active = 1').all();
  const unresolvedTracks = new Set();
  const unresolvedTeachers = new Set();
  const skippedTracks = new Set();
  const skippedTeachers = new Set();

  // Returns a track, null (skip the lessons) or undefined (needs the user's choice)
  const resolveTrack = name => {
    if (Object.prototype.hasOwnProperty.call(trackMap, name)) {
      if (trackMap[name] === null) return null;
      return tracks.find(item => item.id === Number(trackMap[name]));
    }
    const key = normalizeTrackSpecialization(name);
    const direct = tracks.find(item => normalizeTrackSpecialization(item.name) === key);
    if (direct) return direct;
    const alias = mergedAliases.find(item => normalizeTrackSpecialization(item.name) === key);
    return alias && tracks.find(item => item.id === alias.merged_into);
  };

  const resolveTeacher = (cleanName, track) => {
    let teacher;
    if (Object.prototype.hasOwnProperty.call(teacherMap, cleanName)) {
      if (teacherMap[cleanName] === null) return null;
      if (teacherMap[cleanName] === 'new') {
        teacher = teachers.find(item => item.name === cleanName);
        if (!teacher) {
          const existing = db.prepare('SELECT id, name, specialization FROM teachers WHERE name = ?').get(cleanName);
          if (existing) {
            db.prepare('UPDATE teachers SET active = 1 WHERE id = ?').run(existing.id);
            teacher = existing;
          } else {
            const id = Number(db.prepare('INSERT INTO teachers (name, specialization, active) VALUES (?, ?, 1)')
              .run(cleanName, track.name).lastInsertRowid);
            teacher = { id, name: cleanName, specialization: track.name };
            summary.teachers_created.push(cleanName);
          }
          teachers.push(teacher);
        }
      } else {
        teacher = teachers.find(item => item.id === Number(teacherMap[cleanName]));
      }
    } else {
      teacher = findTeacher(teachers, cleanName, [track.name]);
    }
    if (!teacher) return undefined;
    if (!teacherMatchesTrack(teacher.specialization, [track.name])) {
      const specialization = [teacher.specialization, track.name].filter(Boolean).join('; ');
      db.prepare('UPDATE teachers SET specialization = ? WHERE id = ?').run(specialization, teacher.id);
      teacher.specialization = specialization;
    }
    return teacher;
  };

  const run = db.transaction(() => {
    const cleared = new Set();
    const seen = new Set();
    const perTrack = new Map();
    for (const sheet of parsed.sheets) {
      for (const lesson of sheet.lessons) {
        if (!validTime(lesson.start, lesson.end)) {
          summary.warnings.push(`דולג: שעות לא תקינות (${lesson.trackName}: ${lesson.start}-${lesson.end})`);
          continue;
        }
        const track = resolveTrack(lesson.trackName);
        if (track === null) { skippedTracks.add(lesson.trackName); continue; }
        if (!track) { unresolvedTracks.add(lesson.trackName); continue; }
        const teacher = resolveTeacher(lesson.teacherName, track);
        if (teacher === null) { skippedTeachers.add(lesson.teacherName); continue; }
        if (!teacher) { unresolvedTeachers.add(lesson.teacherName); continue; }

        const clearKey = `${track.id}|${sheet.studyYear}`;
        if (!cleared.has(clearKey)) {
          cleared.add(clearKey);
          summary.removed += db.prepare('DELETE FROM track_schedule_slots WHERE track_id = ? AND study_year = ?')
            .run(track.id, sheet.studyYear).changes;
        }
        const dedupeKey = [clearKey, lesson.day, lesson.start, lesson.end, teacher.id].join('|');
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        const roomNumber = roomNumberFrom(lesson.roomText);
        const room = roomNumber && usableRooms.has(roomNumber) ? roomNumber : null;
        if (roomNumber && !room) {
          summary.warnings.push(`חדר ${roomNumber} אינו זמין לשיבוץ, השיעור נשמר ללא חדר (${track.name}, יום ${DAY_LABELS[lesson.day]} ${lesson.start})`);
        }
        const period = periods.find(item => item.start_time === lesson.start && item.end_time === lesson.end);
        db.prepare(`
          INSERT INTO track_schedule_slots (
            track_id, study_year, teacher_id, day_of_week, period_name, start_time, end_time,
            subject, room_number, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(track.id, sheet.studyYear, teacher.id, lesson.day, period?.name || 'שיעור',
          lesson.start, lesson.end, lesson.subject, room, userId);
        summary.lessons++;
        const stats = perTrack.get(clearKey) || { track: track.name, study_year: sheet.studyYear, lessons: 0 };
        stats.lessons++;
        perTrack.set(clearKey, stats);
      }
    }
    summary.years = [...perTrack.values()];
    summary.unresolved_tracks = [...unresolvedTracks];
    summary.unresolved_teachers = [...unresolvedTeachers];
    if (skippedTracks.size) summary.warnings.push(`מסלולים שדולגו לפי בחירתך: ${[...skippedTracks].join(', ')}`);
    if (skippedTeachers.size) summary.warnings.push(`שיעורים של מורות שדולגו לפי בחירתך: ${[...skippedTeachers].join(', ')}`);
    if (summary.teachers_created.length) summary.warnings.push(`מורות חדשות: ${summary.teachers_created.join(', ')}`);
    if (dryRun || unresolvedTracks.size || unresolvedTeachers.size) throw new RollbackPreview();
    summary.applied = true;
  });

  try {
    run();
  } catch (error) {
    if (!(error instanceof RollbackPreview)) throw error;
  }
  return summary;
}

function parseMapping(raw) {
  if (!raw) return {};
  const value = JSON.parse(raw);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('בחירת ההתאמות אינה תקינה');
  return value;
}

function registerTrackScheduleImportRoutes(app, db, { upload }) {
  app.post('/api/track-schedules/import', upload.single('file'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'לא נבחר קובץ' });
    const fallbackYear = ['ה', 'ו'].includes(req.body?.study_year) ? req.body.study_year : null;
    try {
      const parsed = parseTrackScheduleWorkbook(req.file.buffer, fallbackYear);
      const summary = importTrackSchedule(db, parsed, {
        dryRun: req.body?.dry_run === '1' || req.body?.dry_run === 'true',
        userId: req.user?.id || null,
        trackMap: parseMapping(req.body?.track_map),
        teacherMap: parseMapping(req.body?.teacher_map)
      });
      res.json(summary);
    } catch (error) {
      console.error('Track schedule import failed:', error);
      res.status(400).json({ error: error.message || 'ייבוא מערכת המסלולים נכשל' });
    }
  });
}

module.exports = {
  parseTrackScheduleWorkbook,
  parseSheet,
  importTrackSchedule,
  registerTrackScheduleImportRoutes
};
