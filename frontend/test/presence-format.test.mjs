import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  PRESENCE_LABELS, formatClock, israelToday, lastSeenText, relativeTime, timeRange,
} from '../src/app/pages/admin/presence-format.ts';

// 2026-12-03 10:00 Israel time (winter, UTC+2)
const NOW = Date.parse('2026-12-03T08:00:00Z');
const ago = (ms) => new Date(NOW - ms).toISOString();
const MIN = 60_000;

test('the three labels', () => {
  assert.deepEqual(PRESENCE_LABELS, { active: 'משתמשת', online: 'נמצאת', offline: 'לא נמצאת' });
});

test('clock is shown in Israel time', () => {
  assert.equal(formatClock('2026-12-03T08:05:00Z'), '10:05');
  assert.equal(formatClock('2026-07-01T08:05:00Z'), '11:05'); // summer time
  assert.equal(formatClock('2026-12-02T22:30:00Z'), '00:30');
  assert.equal(formatClock(null), '');
  assert.equal(formatClock('not a date'), '');
});

test('relative time for the last action', () => {
  assert.equal(relativeTime(ago(10_000), NOW), 'עכשיו');
  assert.equal(relativeTime(ago(MIN), NOW), 'לפני דקה');
  assert.equal(relativeTime(ago(2 * MIN), NOW), 'לפני שתי דקות');
  assert.equal(relativeTime(ago(4 * MIN + 59_000), NOW), 'לפני 4 דקות');
  assert.equal(relativeTime(ago(59 * MIN), NOW), 'לפני 59 דקות');
  assert.equal(relativeTime(ago(60 * MIN), NOW), 'לפני שעה');
  assert.equal(relativeTime(ago(150 * MIN), NOW), 'לפני שעתיים');
  assert.equal(relativeTime(ago(5 * 60 * MIN), NOW), 'לפני 5 שעות');
  // a timestamp slightly in the future (clock skew) is not negative
  assert.equal(relativeTime(new Date(NOW + 5000).toISOString(), NOW), 'עכשיו');
  assert.equal(relativeTime(null, NOW), '');
});

test('last seen: today, yesterday, this year, older, never', () => {
  assert.equal(lastSeenText('2026-12-03T06:15:00Z', NOW), 'היום 08:15');
  assert.equal(lastSeenText('2026-12-02T21:59:00Z', NOW), 'אתמול 23:59');
  assert.equal(lastSeenText('2026-12-02T22:01:00Z', NOW), 'היום 00:01');
  assert.equal(lastSeenText('2026-11-28T14:40:00Z', NOW), '28/11 16:40');
  assert.equal(lastSeenText('2025-11-28T14:40:00Z', NOW), '28/11/2025');
  assert.equal(lastSeenText(null, NOW), 'לא נכנסה עדיין');
});

test('yesterday is correct right after midnight and across month/year boundaries', () => {
  const jan1 = Date.parse('2026-12-31T22:10:00Z'); // 00:10 on 1 Jan 2027 in Israel
  assert.equal(israelToday(jan1), '2027-01-01');
  assert.equal(lastSeenText('2026-12-31T20:00:00Z', jan1), 'אתמול 22:00');
});

test('time range for grouped entries', () => {
  assert.equal(timeRange('2026-12-03T07:00:00Z', '2026-12-03T07:00:30Z'), '09:00');
  assert.equal(timeRange('2026-12-03T07:00:00Z', '2026-12-03T07:40:00Z'), '09:00–09:40');
});
