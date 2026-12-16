import test from 'node:test';
import assert from 'node:assert/strict';
import { loanMayCharge, readPaymentFrameMessage } from '../src/app/utils/payment-message.ts';

const expected = { origin: 'http://10.0.0.5:3000', sessionId: 'abc' };

test('accepts only our origin and our session', () => {
  const msg = { type: 'studio-payment', sessionId: 'abc', status: 'returned' };
  assert.equal(readPaymentFrameMessage(msg, 'http://10.0.0.5:3000', expected), 'returned');
  assert.equal(readPaymentFrameMessage({ ...msg, status: 'cancelled' }, 'http://10.0.0.5:3000', expected), 'cancelled');
  assert.equal(readPaymentFrameMessage(msg, 'https://evil.example', expected), null);
  assert.equal(readPaymentFrameMessage({ ...msg, sessionId: 'other' }, 'http://10.0.0.5:3000', expected), null);
  assert.equal(readPaymentFrameMessage({ ...msg, status: 'paid' }, 'http://10.0.0.5:3000', expected), null);
  assert.equal(readPaymentFrameMessage('returned', 'http://10.0.0.5:3000', expected), null);
  assert.equal(readPaymentFrameMessage(msg, '', { origin: '', sessionId: 'abc' }), null);
});

test('card is needed only when a charge is possible', () => {
  const tripod = { category: 'ציוד צילום', overdue_price_per_day: 0 };
  const camera = { category: 'ציוד צילום', overdue_price_per_day: 15 };
  const laptop = { category: 'מחשב נייד', overdue_price_per_day: 50 };
  const personal = { category: 'ציוד צילום', subcategory: 'מצלמות אישיות', overdue_price_per_day: 20 };
  assert.equal(loanMayCharge('loan', [tripod]), false);
  assert.equal(loanMayCharge('loan', [tripod, camera]), true);
  assert.equal(loanMayCharge('rental', [tripod]), true);
  assert.equal(loanMayCharge('rental', [laptop]), false);
  assert.equal(loanMayCharge('loan', [laptop, personal]), false);
  assert.equal(loanMayCharge('rental', []), false);
});
