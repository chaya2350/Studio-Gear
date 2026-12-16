import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildExportFileName, studentsExportFileName } from '../src/app/utils/export-file-name.ts';
import { toStudyYear } from '../src/app/pages/approvals/study-year.ts';

test('track + year filter becomes the file name', () => {
  assert.equal(
    studentsExportFileName({ mode: 'track', track: 'אדריכלות', yearLabel: toStudyYear('א') }),
    'תלמידות אדריכלות א.xlsx'
  );
});

test('track only, year only, and nothing selected in track mode', () => {
  assert.equal(studentsExportFileName({ mode: 'track', track: 'אדריכלות' }), 'תלמידות אדריכלות.xlsx');
  assert.equal(studentsExportFileName({ mode: 'track', yearLabel: 'ב' }), 'תלמידות ב.xlsx');
  assert.equal(studentsExportFileName({ mode: 'track' }), 'תלמידות.xlsx');
});

test('year "ד" maps to the label shown on screen', () => {
  assert.equal(
    studentsExportFileName({ mode: 'track', track: 'גרפיקה', yearLabel: toStudyYear('ד') }),
    'תלמידות גרפיקה עולה לשנה א׳.xlsx'
  );
});

test('class filter uses the class label', () => {
  assert.equal(studentsExportFileName({ mode: 'class', classLabel: 'כיתה יג1' }), 'תלמידות כיתה יג1.xlsx');
  assert.equal(studentsExportFileName({ mode: 'class' }), 'תלמידות.xlsx');
});

test('all mode', () => {
  assert.equal(studentsExportFileName({ mode: 'all' }), 'תלמידות.xlsx');
});

test('stale selections from another mode are ignored', () => {
  assert.equal(studentsExportFileName({ mode: 'all', track: 'אדריכלות', classLabel: 'כיתה יג1' }), 'תלמידות.xlsx');
  assert.equal(studentsExportFileName({ mode: 'class', track: 'אדריכלות', classLabel: 'כיתה יג1' }), 'תלמידות כיתה יג1.xlsx');
});

test('coordinator track is included when no track is chosen', () => {
  assert.equal(studentsExportFileName({ mode: 'all', coordinatorTrack: 'עיצוב פנים' }), 'תלמידות עיצוב פנים.xlsx');
  assert.equal(studentsExportFileName({ mode: 'track', yearLabel: 'א', coordinatorTrack: 'עיצוב פנים' }), 'תלמידות עיצוב פנים א.xlsx');
  assert.equal(studentsExportFileName({ mode: 'track', track: 'עיצוב פנים', coordinatorTrack: 'עיצוב פנים' }), 'תלמידות עיצוב פנים.xlsx');
});

test('free-text search is appended', () => {
  assert.equal(
    studentsExportFileName({ mode: 'track', track: 'אדריכלות', yearLabel: 'א', search: '  כהן ' }),
    'תלמידות אדריכלות א - חיפוש כהן.xlsx'
  );
  assert.equal(studentsExportFileName({ mode: 'all', search: '   ' }), 'תלמידות.xlsx');
});

test('characters that are illegal in Windows file names are cleaned', () => {
  assert.equal(buildExportFileName(['מחזור תשפ"ה'], 'xlsx'), 'מחזור תשפ״ה.xlsx');
  assert.equal(buildExportFileName(['גרפיקה/אדריכלות'], 'xlsx'), 'גרפיקה-אדריכלות.xlsx');
  assert.equal(buildExportFileName(['a<b>c:d*e?f|g\\h'], 'xlsx'), 'abcdef-g-h.xlsx');
  assert.equal(buildExportFileName(['סוף. '], 'xlsx'), 'סוף.xlsx');
  assert.equal(buildExportFileName(['', null, undefined], '.xlsx'), 'ייצוא.xlsx');
  assert.equal(buildExportFileName(['???'], 'xlsx', 'תלמידות'), 'תלמידות.xlsx');
});

test('very long names are truncated', () => {
  const name = buildExportFileName(['א'.repeat(500)], 'xlsx');
  assert.equal(name, 'א'.repeat(150) + '.xlsx');
});
