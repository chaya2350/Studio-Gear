const test = require('node:test');
const assert = require('node:assert/strict');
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
