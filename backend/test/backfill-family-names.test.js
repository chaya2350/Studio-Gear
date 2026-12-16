const test = require('node:test');
const assert = require('node:assert/strict');
const { readImportRows, buildPlan } = require('../backfill-family-names');

test('readImportRows maps id to family and given name from every sheet', () => {
  const sheets = [
    [['מס\' זהות', 'משפחה', 'שם פרטי'], ['217649045', 'אבוביץ ', 'שפרה מרים']],
    [['ת. זהות', 'משפחה', 'שם פרטי'], [336079199, 'אולך', 'אסתר ']],
  ];
  const map = readImportRows(sheets);
  assert.deepEqual(map.get('217649045'), { family: 'אבוביץ', given: 'שפרה מרים' });
  assert.deepEqual(map.get('336079199'), { family: 'אולך', given: 'אסתר' });
});

test('buildPlan fills missing family and given fields and keeps existing extra data', () => {
  const importMap = new Map([['216803106', { family: 'דכנר', given: 'אסתר' }]]);
  const students = [{ id: 1, id_number: '216803106', name: 'אסתר דכנר', extra_data: '{"שם":"אסתי"}' }];
  const { updates, skipped } = buildPlan(students, importMap);
  assert.equal(skipped.length, 0);
  assert.equal(updates.length, 1);
  const saved = JSON.parse(updates[0].extra_data);
  assert.equal(saved['שם משפחה'], 'דכנר');
  assert.equal(saved['שם פרטי'], 'אסתר');
  assert.equal(saved['שם'], 'אסתי');
});

test('buildPlan does not overwrite existing family field', () => {
  const importMap = new Map([['1', { family: 'כהן', given: 'רחל' }]]);
  const students = [{ id: 1, id_number: '1', name: 'רחל כהן', extra_data: '{"שם משפחה":"כהן"}' }];
  const { updates } = buildPlan(students, importMap);
  const saved = JSON.parse(updates[0].extra_data);
  assert.equal(saved['שם משפחה'], 'כהן');
  assert.equal(saved['שם פרטי'], 'רחל');
});

test('buildPlan skips students missing from the file or whose name does not match', () => {
  const importMap = new Map([['1', { family: 'כהן', given: 'רחל' }]]);
  const students = [
    { id: 1, id_number: '2', name: 'שרה לוי', extra_data: '{}' },
    { id: 2, id_number: '1', name: 'מישהי אחרת', extra_data: '{}' },
  ];
  const { updates, skipped } = buildPlan(students, importMap);
  assert.equal(updates.length, 0);
  assert.equal(skipped.length, 2);
});
