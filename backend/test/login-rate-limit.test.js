const test = require('node:test');
const assert = require('node:assert/strict');
const { createLoginRateLimiter } = require('../login-rate-limit');

function clock(start = 1_000_000) {
  let time = start;
  return { now: () => time, advance: (ms) => { time += ms; } };
}

test('blocks an email after too many failures and frees it after the window', () => {
  const c = clock();
  const limiter = createLoginRateLimiter({ windowMs: 60_000, maxPerEmail: 3, maxPerIp: 100, now: c.now });
  for (let i = 0; i < 3; i++) {
    assert.equal(limiter.retryAfterSeconds('1.1.1.1', 'a@b.c'), 0);
    limiter.recordFailure('1.1.1.1', 'a@b.c');
  }
  assert.equal(limiter.retryAfterSeconds('1.1.1.1', 'A@B.C'), 60);
  assert.equal(limiter.retryAfterSeconds('1.1.1.1', 'other@b.c'), 0);
  c.advance(60_001);
  assert.equal(limiter.retryAfterSeconds('1.1.1.1', 'a@b.c'), 0);
});

test('blocks an address that tries many emails', () => {
  const c = clock();
  const limiter = createLoginRateLimiter({ windowMs: 60_000, maxPerEmail: 100, maxPerIp: 4, now: c.now });
  for (let i = 0; i < 4; i++) limiter.recordFailure('2.2.2.2', `u${i}@x.y`);
  assert.ok(limiter.retryAfterSeconds('2.2.2.2', 'new@x.y') > 0);
  assert.equal(limiter.retryAfterSeconds('3.3.3.3', 'new@x.y'), 0);
});

test('a successful sign-in clears the email count', () => {
  const c = clock();
  const limiter = createLoginRateLimiter({ windowMs: 60_000, maxPerEmail: 2, maxPerIp: 100, now: c.now });
  limiter.recordFailure('1.1.1.1', 'a@b.c');
  limiter.recordSuccess('1.1.1.1', 'a@b.c');
  limiter.recordFailure('1.1.1.1', 'a@b.c');
  assert.equal(limiter.retryAfterSeconds('1.1.1.1', 'a@b.c'), 0);
});
