import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { nameMatches } from '../src/app/utils/name-search.ts';

test('name search works in either word order', () => {
  assert.equal(nameMatches('כהן רחל', 'רחל כהן'), true);
  assert.equal(nameMatches('כהן רחל', 'כהן רחל'), true);
  assert.equal(nameMatches('כהן רחל', 'כהן'), true);
  assert.equal(nameMatches('כהן רחל', 'רח'), true);
  assert.equal(nameMatches('בן דוד רחל לאה', 'לאה בן'), true);
});

test('every word must match', () => {
  assert.equal(nameMatches('כהן רחל', 'רחל לוי'), false);
  assert.equal(nameMatches('כהן רחל', 'שרה'), false);
});

test('empty query matches everything; spaces and case are ignored', () => {
  assert.equal(nameMatches('כהן רחל', ''), true);
  assert.equal(nameMatches('כהן רחל', '   '), true);
  assert.equal(nameMatches('Cohen Rachel', 'rachel COHEN'), true);
  assert.equal(nameMatches('כהן   רחל', '  רחל    כהן '), true);
  assert.equal(nameMatches(null, 'רחל'), false);
  assert.equal(nameMatches(undefined, ''), true);
});
