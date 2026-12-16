// בניית טבלאות להדפסת מערכות: מורה (ימים × שעות), חדר (ימים × שעות), יום (חדרים × שעות).

export interface PrintLesson {
  key: string;
  kind: 'class' | 'track' | 'manual';
  teacher_id: number | null;
  teacher_name: string;
  group: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  subject: string;
  room_number: string | null;
}

export interface PrintPeriod { name: string; start_time: string; end_time: string; }
export interface PrintRoom { number: string; name: string; floor: number; }

export interface TimeRow { start: string; end: string; label: string; }

/** שורות הזמן: כל צירוף התחלה–סיום שמופיע בשיעורים, עם שם השיעור ממערכת הצלצולים אם יש */
export function timeRows(lessons: PrintLesson[], periods: PrintPeriod[] = []): TimeRow[] {
  const seen = new Map<string, TimeRow>();
  for (const lesson of lessons) {
    const key = `${lesson.start_time}|${lesson.end_time}`;
    if (seen.has(key)) continue;
    const period = periods.find(p => p.start_time === lesson.start_time && (!lesson.end_time || p.end_time === lesson.end_time))
      || periods.find(p => p.start_time === lesson.start_time);
    seen.set(key, { start: lesson.start_time, end: lesson.end_time, label: period?.name || '' });
  }
  return [...seen.values()].sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
}

export interface Grid<C> {
  rows: TimeRow[];
  columns: C[];
  /** cells[rowIndex][columnIndex] */
  cells: PrintLesson[][][];
}

function buildGrid<C>(lessons: PrintLesson[], columns: C[], columnOf: (l: PrintLesson) => number, periods: PrintPeriod[]): Grid<C> {
  const rows = timeRows(lessons, periods);
  const rowIndex = new Map(rows.map((r, i) => [`${r.start}|${r.end}`, i]));
  const cells = rows.map(() => columns.map(() => [] as PrintLesson[]));
  for (const lesson of lessons) {
    const col = columnOf(lesson);
    const row = rowIndex.get(`${lesson.start_time}|${lesson.end_time}`);
    if (col >= 0 && row !== undefined) cells[row][col].push(lesson);
  }
  return { rows, columns, cells };
}

const WEEK_DAYS = [0, 1, 2, 3, 4];

/** מערכת שבועית של מורה: ימים × שעות */
export function teacherGrid(lessons: PrintLesson[], teacherId: number, periods: PrintPeriod[] = []): Grid<number> {
  const mine = lessons.filter(l => l.teacher_id === teacherId);
  return buildGrid(mine, WEEK_DAYS, l => WEEK_DAYS.indexOf(l.day_of_week), periods);
}

/** מערכת שבועית של חדר: ימים × שעות */
export function roomGrid(lessons: PrintLesson[], roomNumber: string, periods: PrintPeriod[] = []): Grid<number> {
  const inRoom = lessons.filter(l => l.room_number === roomNumber);
  return buildGrid(inRoom, WEEK_DAYS, l => WEEK_DAYS.indexOf(l.day_of_week), periods);
}

/** יום אחד: חדרים × שעות. רק חדרים שיש בהם שיעור באותו יום */
export function dayGrid(lessons: PrintLesson[], day: number, rooms: PrintRoom[], periods: PrintPeriod[] = []): Grid<PrintRoom> {
  const today = lessons.filter(l => l.day_of_week === day && l.room_number);
  const used = new Set(today.map(l => l.room_number));
  const columns = rooms.filter(r => used.has(r.number));
  // חדר שקיים בשיעורים אבל לא במפת החדרים — עדיין מוצג
  for (const number of used) {
    if (number && !columns.some(r => r.number === number)) columns.push({ number, name: '', floor: 0 });
  }
  return buildGrid(today, columns, l => columns.findIndex(r => r.number === l.room_number), periods);
}

/** חדרים שיש בהם לפחות שיעור אחד בשבוע, לפי סדר מפת החדרים */
export function roomsInUse(lessons: PrintLesson[], rooms: PrintRoom[]): PrintRoom[] {
  const used = new Set(lessons.map(l => l.room_number).filter(Boolean));
  const known = rooms.filter(r => used.has(r.number));
  const unknown = [...used].filter(n => !rooms.some(r => r.number === n)).map(number => ({ number: number!, name: '', floor: 0 }));
  return [...known, ...unknown];
}

/** שיעורים (לא הזמנות ידניות) שלא שובץ להם חדר */
export function lessonsWithoutRoom(lessons: PrintLesson[]): PrintLesson[] {
  return lessons.filter(l => !l.room_number && l.kind !== 'manual');
}

export function hasLessons(grid: Grid<unknown>): boolean {
  return grid.cells.some(row => row.some(cell => cell.length > 0));
}
