const test = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_ROOMS } = require('../../seminars/gur/rooms');

test('room map preserves unique room numbers, fractional floors and leading zeroes', () => {
  const numbers = DEFAULT_ROOMS.map(room => room.number);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.deepEqual([...new Set(DEFAULT_ROOMS.map(room => room.floor))], [4, 3.5, 3, 2, 1, 0.5, 0]);
  assert.ok(numbers.includes('001'));
  assert.ok(numbers.includes('051'));
  assert.equal(DEFAULT_ROOMS.length, 49);
});

test('room flags and source capacities are retained', () => {
  const find = number => DEFAULT_ROOMS.find(room => room.number === number);
  assert.equal(find('407').usable, false);
  assert.equal(find('405').computers, true);
  assert.equal(find('311').projector, true);
  assert.equal(find('201').capacity, 37);
  assert.equal(find('201').capacityNeedsConfirmation, false);
  assert.equal(find('201').airConditioner, '200/210');
  assert.equal(find('005').usable, false);
  assert.equal(find('351').name, "חדר תה - ה' ו'");
  assert.equal(find('051').name, 'חדר ניקיון');
  assert.equal(find('007').name, 'הקבצה 6');
  assert.equal(find('משרדים').capacity, 4);
});

const { DEFAULT_ROOMS: DEMO_ROOMS } = require('../../seminars/example/rooms');

test('demo room map has unique room numbers and keeps leading zeroes', () => {
  const numbers = DEMO_ROOMS.map(room => room.number);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.deepEqual([...new Set(DEMO_ROOMS.map(room => room.floor))], [3, 2, 1, 0]);
  assert.ok(numbers.includes('001'));
});

test('demo room map has no high-school classes and includes offices', () => {
  const names = DEMO_ROOMS.map(room => room.name);
  assert.ok(!names.some(name => /^[אבגד]'\d/.test(name)));
  for (const office of ['לשכת המנהלת', 'מזכירות', 'הנהלת חשבונות', 'חדר ישיבות']) assert.ok(names.includes(office));
  const find = number => DEMO_ROOMS.find(room => room.number === number);
  assert.equal(find('110').usable, false);
  assert.equal(find('310').computers, true);
  assert.equal(find('104').usable, true);
});
