import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  timeRows, teacherGrid, roomGrid, dayGrid, roomsInUse, lessonsWithoutRoom, hasLessons,
} from '../src/app/pages/schedule/print-grids.ts';

const L = (key, o) => ({ key, kind: 'class', teacher_id: 1, teacher_name: 'כהן רחל', group: 'יג1', subject: '', room_number: '101', end_time: '08:45', ...o });
const lessons = [
  L('a', { day_of_week: 0, start_time: '08:00' }),
  L('b', { day_of_week: 0, start_time: '09:00', end_time: '09:45', room_number: '102' }),
  L('c', { day_of_week: 2, start_time: '08:00', teacher_id: 2, teacher_name: 'לוי לאה', group: 'יד2' }),
  // two lessons at the same time in the same room (e.g. merged classes)
  L('d', { day_of_week: 2, start_time: '08:00', teacher_id: 3, group: 'יד3' }),
  L('e', { day_of_week: 3, start_time: '10:00', end_time: '10:45', room_number: null }),
  { key: 'm', kind: 'manual', teacher_id: null, teacher_name: '', group: 'ישיבת צוות', subject: '', day_of_week: 3, start_time: '12:00', end_time: '13:00', room_number: '201' },
];
const periods = [{ name: 'שיעור 1', start_time: '08:00', end_time: '08:45' }, { name: 'שיעור 2', start_time: '09:00', end_time: '09:45' }];
const rooms = [{ number: '201', name: 'אולם', floor: 2 }, { number: '101', name: 'מחשבים', floor: 1 }, { number: '102', name: '', floor: 1 }];

test('time rows are unique, sorted, and labelled from the bell schedule', () => {
  assert.deepEqual(timeRows(lessons, periods), [
    { start: '08:00', end: '08:45', label: 'שיעור 1' },
    { start: '09:00', end: '09:45', label: 'שיעור 2' },
    { start: '10:00', end: '10:45', label: '' },
    { start: '12:00', end: '13:00', label: '' },
  ]);
});

test('teacher grid: only her lessons, days as columns', () => {
  const g = teacherGrid(lessons, 1, periods);
  assert.deepEqual(g.rows.map(r => r.start), ['08:00', '09:00', '10:00']);
  assert.deepEqual(g.columns, [0, 1, 2, 3, 4]);
  assert.deepEqual(g.cells[0][0].map(l => l.key), ['a']);
  assert.deepEqual(g.cells[1][0].map(l => l.key), ['b']);
  assert.deepEqual(g.cells[2][3].map(l => l.key), ['e']); // lesson without a room still appears for the teacher
  assert.equal(g.cells[0][2].length, 0);
  assert.equal(hasLessons(g), true);
  assert.equal(hasLessons(teacherGrid(lessons, 99)), false);
});

test('room grid: everything in that room, including other teachers and manual bookings', () => {
  const g = roomGrid(lessons, '101');
  assert.deepEqual(g.cells[0][2].map(l => l.key), ['c', 'd']); // two at once
  assert.deepEqual(g.cells[0][0].map(l => l.key), ['a']);
  assert.deepEqual(roomGrid(lessons, '201').cells[0][3].map(l => l.key), ['m']);
});

test('day grid: rooms used that day as columns in room-map order', () => {
  const g = dayGrid(lessons, 0, rooms, periods);
  assert.deepEqual(g.columns.map(r => r.number), ['101', '102']);
  assert.deepEqual(g.rows.map(r => r.label), ['שיעור 1', 'שיעור 2']);
  assert.deepEqual(g.cells[0][0].map(l => l.key), ['a']);
  assert.deepEqual(g.cells[1][1].map(l => l.key), ['b']);
  // a lesson without a room is not on the room grid
  assert.ok(!dayGrid(lessons, 3, rooms).cells.flat(2).some(l => l.key === 'e'));
  // a room missing from the room map is still shown
  const odd = dayGrid([L('x', { day_of_week: 1, start_time: '08:00', room_number: 'מעבדה' })], 1, rooms);
  assert.deepEqual(odd.columns.map(r => r.number), ['מעבדה']);
  assert.equal(dayGrid(lessons, 4, rooms).columns.length, 0);
});

test('rooms in use and lessons without a room', () => {
  assert.deepEqual(roomsInUse(lessons, rooms).map(r => r.number), ['201', '101', '102']);
  assert.deepEqual(lessonsWithoutRoom(lessons).map(l => l.key), ['e']);
});
