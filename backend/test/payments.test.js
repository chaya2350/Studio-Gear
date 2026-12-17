'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Database = require('better-sqlite3');
const {
  initializePaymentSchema, paymentConfigFromEnv, computeLoanCharge,
  createMockProvider, createPeleCardProvider, createPaymentService,
} = require('../payments');

function setup(provider = createMockProvider()) {
  const db = new Database(':memory:');
  db.exec(`CREATE TABLE loans (id INTEGER PRIMARY KEY, payment_status TEXT DEFAULT 'pending', card_last4 TEXT, card_expiry TEXT)`);
  initializePaymentSchema(db);
  db.prepare('INSERT INTO loans (id) VALUES (1)').run();
  return { db, service: createPaymentService(db, provider) };
}

async function saveCard(service, card = 'approve', userId = 7) {
  const { sessionId, url, returnOrigin } = await service.startTokenizeSession({ userId, publicBaseUrl: 'http://10.0.0.5:3000' });
  assert.match(url, /^http:\/\/10\.0\.0\.5:3000\/payment-gateway\/mock\?session=[a-f0-9]{48}$/);
  assert.equal(returnOrigin, 'http://10.0.0.5:3000');
  assert.equal(service.recordReturn(sessionId, { result: 'ok', card }), true);
  return { sessionId, ...(await service.confirmTokenizeSession(sessionId, userId)) };
}

test('schema adds payment_method_id to loans and is idempotent', () => {
  const { db } = setup();
  initializePaymentSchema(db);
  assert.ok(db.prepare('PRAGMA table_info(loans)').all().some(c => c.name === 'payment_method_id'));
});

test('config: defaults to mock, validates provider and PeleCard credentials', () => {
  assert.equal(paymentConfigFromEnv({}).provider, 'mock');
  assert.throws(() => paymentConfigFromEnv({ PAYMENT_PROVIDER: 'paypal' }), /לא מוכר/);
  assert.throws(() => paymentConfigFromEnv({ PAYMENT_PROVIDER: 'pelecard', PELECARD_TERMINAL: '1' }), /PELECARD_USER.*PELECARD_PASSWORD/);
  const ok = paymentConfigFromEnv({ PAYMENT_PROVIDER: 'pelecard', PELECARD_TERMINAL: '1', PELECARD_USER: 'u', PELECARD_PASSWORD: 'p', PAYMENT_PUBLIC_BASE_URL: 'https://x.local/' });
  assert.equal(ok.publicBaseUrl, 'https://x.local');
});

test('computeLoanCharge: rental by actual days, overdue fee only when late', () => {
  assert.deepEqual(computeLoanCharge({ loan_type: 'rental', loan_date: '2026-12-01', expected_return: '2026-12-05', price_per_day: 20 }, '2026-12-04'), { amount: 60, isOverdue: false });
  assert.deepEqual(computeLoanCharge({ loan_type: 'rental', loan_date: '2026-12-03', expected_return: '2026-12-05', rental_price_per_day: 15 }, '2026-12-03'), { amount: 15, isOverdue: false });
  assert.deepEqual(computeLoanCharge({ loan_type: 'loan', loan_date: '2026-12-01', expected_return: '2026-12-02', overdue_price_per_day: 10 }, '2026-12-05'), { amount: 30, isOverdue: true });
  assert.equal(computeLoanCharge({ loan_type: 'loan', loan_date: '2026-12-01', expected_return: '2026-12-09', overdue_price_per_day: 10 }, '2026-12-05').amount, 0);
});

test('tokenize: saves token + last4 only, confirm is idempotent', async () => {
  const { db, service } = setup();
  const saved = await saveCard(service);
  assert.equal(saved.last4, '4242');
  const row = db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(saved.paymentMethodId);
  assert.match(row.token, /^mock-approve-/);
  assert.equal(Object.keys(row).some(k => /cvv|number|pan/i.test(k)), false);
  const again = await service.confirmTokenizeSession(saved.sessionId, 7);
  assert.equal(again.paymentMethodId, saved.paymentMethodId);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM payment_methods').get().n, 1);
});

test('tokenize: other user cannot confirm, unfinished/cancelled/expired sessions fail', async () => {
  let clock = new Date('2026-12-03T10:00:00Z');
  const db = new Database(':memory:');
  db.exec('CREATE TABLE loans (id INTEGER PRIMARY KEY, payment_status TEXT)');
  initializePaymentSchema(db);
  const service = createPaymentService(db, createMockProvider(), { now: () => clock });

  const a = await service.startTokenizeSession({ userId: 1, publicBaseUrl: 'http://h' });
  await assert.rejects(service.confirmTokenizeSession(a.sessionId, 1), /עדיין לא הסתיימה/);
  service.recordReturn(a.sessionId, { result: 'ok', card: 'approve' });
  await assert.rejects(service.confirmTokenizeSession(a.sessionId, 2), /לא נמצאה/);
  await assert.rejects(service.confirmTokenizeSession('nope', 1), /לא נמצאה/);

  const b = await service.startTokenizeSession({ userId: 1, publicBaseUrl: 'http://h' });
  service.recordReturn(b.sessionId, { result: 'cancel' });
  await assert.rejects(service.confirmTokenizeSession(b.sessionId, 1), /בוטל/);
  assert.equal(service.recordReturn(b.sessionId, { result: 'ok', card: 'approve' }), false, 'failed session cannot be reopened');

  const c = await service.startTokenizeSession({ userId: 1, publicBaseUrl: 'http://h' });
  service.recordReturn(c.sessionId, { result: 'ok', card: 'approve' });
  clock = new Date('2026-12-03T10:31:00Z');
  await assert.rejects(service.confirmTokenizeSession(c.sessionId, 1), /פג תוקף/);
});

test('charge: approved marks loan charged; second call does not charge again', async () => {
  const { db, service } = setup();
  const card = await saveCard(service);
  db.prepare('UPDATE loans SET payment_method_id = ? WHERE id = 1').run(card.paymentMethodId);
  const result = await service.chargeLoan({ loanId: 1, amount: 45, userId: 7 });
  assert.equal(result.ok, true);
  assert.equal(result.transaction.last4, '4242');
  assert.equal(db.prepare('SELECT payment_status FROM loans WHERE id=1').get().payment_status, 'charged');
  const again = await service.chargeLoan({ loanId: 1, amount: 45, userId: 7 });
  assert.equal(again.alreadyCharged, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM payment_transactions WHERE status='approved'").get().n, 1);
});

test('charge: declined keeps loan pending, new card can then be charged', async () => {
  const { db, service } = setup();
  const bad = await saveCard(service, 'decline');
  db.prepare('UPDATE loans SET payment_method_id = ? WHERE id = 1').run(bad.paymentMethodId);
  const declined = await service.chargeLoan({ loanId: 1, amount: 30 });
  assert.equal(declined.ok, false);
  assert.equal(declined.declined, true);
  assert.equal(db.prepare('SELECT payment_status FROM loans WHERE id=1').get().payment_status, 'pending');

  const good = await saveCard(service, 'approve');
  const ok = await service.chargeLoan({ loanId: 1, amount: 30, paymentMethodId: good.paymentMethodId });
  assert.equal(ok.ok, true);
  const loan = db.prepare('SELECT * FROM loans WHERE id=1').get();
  assert.equal(loan.payment_method_id, good.paymentMethodId);
  assert.equal(loan.card_last4, '4242');
  assert.deepEqual(service.listTransactions(1).map(t => t.status), ['approved', 'declined']);
});

test('charge: no card → 402 needsCard; zero amount rejected', async () => {
  const { service } = setup();
  await assert.rejects(service.chargeLoan({ loanId: 1, amount: 10 }), e => e.status === 402 && e.needsCard === true);
  const card = await saveCard(service);
  await assert.rejects(service.chargeLoan({ loanId: 1, amount: 0, paymentMethodId: card.paymentMethodId }), /אין סכום/);
});

test('charge: concurrent attempt is blocked while first is processing', async () => {
  let release;
  const slow = { ...createMockProvider(), chargeToken: () => new Promise(r => { release = () => r({ ok: true, transactionId: 't', approvalNumber: '1' }); }) };
  const { db, service } = setup(slow);
  const card = await saveCard(service);
  db.prepare('UPDATE loans SET payment_method_id = ? WHERE id = 1').run(card.paymentMethodId);
  const first = service.chargeLoan({ loanId: 1, amount: 10 });
  await assert.rejects(service.chargeLoan({ loanId: 1, amount: 10 }), e => e.status === 409);
  release();
  assert.equal((await first).ok, true);
});

test('charge: provider network error is recorded and not marked charged', async () => {
  const broken = { ...createMockProvider(), chargeToken: async () => { throw new Error('ETIMEDOUT'); } };
  const { db, service } = setup(broken);
  const card = await saveCard(service);
  db.prepare('UPDATE loans SET payment_method_id = ? WHERE id = 1').run(card.paymentMethodId);
  await assert.rejects(service.chargeLoan({ loanId: 1, amount: 10 }), e => e.status === 502 && /לבדוק/.test(e.message));
  assert.equal(db.prepare('SELECT payment_status FROM loans WHERE id=1').get().payment_status, 'pending');
  assert.equal(db.prepare('SELECT status FROM payment_transactions').get().status, 'error');
});

test('PeleCard adapter: sends credentials server-side, amount in agorot, validates token', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith('/PaymentGW/init')) return { ok: true, json: async () => ({ URL: 'https://gateway20.pelecard.biz/PaymentGW?transactionId=abc' }) };
    if (url.endsWith('/PaymentGW/GetTransaction')) return { ok: true, json: async () => ({ StatusCode: '000', ResultData: { Token: 'TKN', CreditCardNumber: '458000******1234', CreditCardExpDate: '1229', AdditionalDetailsParamX: 'S1' } }) };
    return { ok: true, json: async () => ({ StatusCode: '000', ResultData: { PelecardTransactionId: 'T9', DebitApproveNumber: '0123' } }) };
  };
  const p = createPeleCardProvider({ terminal: '123', user: 'u', password: 'p', baseUrl: 'https://gateway20.pelecard.biz' }, fetchImpl);
  const session = await p.createTokenizeSession({ sessionId: 'S1', publicBaseUrl: 'https://studio.local' });
  assert.equal(session.url.startsWith('https://gateway20.pelecard.biz/'), true);
  assert.equal(calls[0].body.CreateToken, 'True');
  assert.match(calls[0].body.GoodURL, /^https:\/\/studio\.local\/payment-gateway\/return\?session=S1&result=ok$/);

  const confirmed = await p.confirmTokenizeSession({ sessionId: 'S1', returnParams: { result: 'ok', PelecardTransactionId: 'X' } });
  assert.deepEqual(confirmed, { ok: true, token: 'TKN', last4: '1234', expiry: '12/29', holder: '' });
  const mismatch = await p.confirmTokenizeSession({ sessionId: 'OTHER', returnParams: { result: 'ok', PelecardTransactionId: 'X' } });
  assert.equal(mismatch.ok, false);

  const charged = await p.chargeToken({ token: 'TKN', amount: 12.5, reference: 'LOAN-1' });
  assert.equal(charged.ok, true);
  assert.equal(calls.at(-1).body.total, '1250');
});
