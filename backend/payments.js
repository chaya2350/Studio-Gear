'use strict';

/**
 * תשלומים להשאלות ציוד.
 *
 * התהליך:
 *   1. בהשאלה שעשויה לחייב (השכרה / ציוד עם קנס איחור) נפתח עמוד תשלום מאובטח של הספק
 *      שבו נשמר הכרטיס כטוקן — בלי חיוב. מספר הכרטיס וה-CVV לא עוברים במערכת שלנו.
 *   2. בהחזרה השרת מחשב את הסכום ומחייב את הטוקן. ההחזרה נרשמת רק אחרי אישור הספק.
 *   3. אם החיוב נדחה — ההחזרה חסומה ואפשר לשמור כרטיס אחר ולנסות שוב.
 *
 * ספקים:
 *   mock      — מצב בדיקה: מדמה את עמוד התשלום והחיוב, בלי כסף אמיתי (ברירת מחדל).
 *   pelecard  — PeleCard. ראו createPeleCardProvider — יש לאמת את שמות השדות מול התיעוד הרשמי.
 */

const { randomBytes } = require('node:crypto');
const { getBranding, isDemoMode } = require('./branding');

const SESSION_TTL_MS = 30 * 60 * 1000;
const CHARGE_LOCK_MS = 2 * 60 * 1000;
const SESSION_ID_PATTERN = /^[a-f0-9]{48}$/;

function initializePaymentSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS payment_sessions (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT 'tokenize',
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'completed', 'failed')),
      provider_ref TEXT,
      return_params TEXT,
      payment_method_id INTEGER,
      error TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS payment_methods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      token TEXT NOT NULL,
      last4 TEXT,
      expiry TEXT,
      holder TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      payment_method_id INTEGER,
      provider TEXT NOT NULL,
      amount REAL NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('processing', 'approved', 'declined', 'error')),
      provider_txn_id TEXT,
      approval_number TEXT,
      error_code TEXT,
      error_message TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE TABLE IF NOT EXISTS fee_payment_charges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      charge_id INTEGER NOT NULL,
      payment_method_id INTEGER,
      provider TEXT NOT NULL,
      amount_agorot INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('processing', 'approved', 'declined', 'error')),
      provider_txn_id TEXT,
      approval_number TEXT,
      error_code TEXT,
      error_message TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_payment_transactions_loan ON payment_transactions(loan_id);
    CREATE INDEX IF NOT EXISTS idx_fee_payment_charges ON fee_payment_charges(charge_id);
  `);
  const loanColumns = db.prepare('PRAGMA table_info(loans)').all().map(c => c.name);
  if (loanColumns.length && !loanColumns.includes('payment_method_id')) {
    db.exec('ALTER TABLE loans ADD COLUMN payment_method_id INTEGER');
  }
  const feeChargeColumns = db.prepare('PRAGMA table_info(fee_charges)').all().map(c => c.name);
  if (feeChargeColumns.length && !feeChargeColumns.includes('payment_method_id')) {
    db.exec('ALTER TABLE fee_charges ADD COLUMN payment_method_id INTEGER');
  }
}

function paymentConfigFromEnv(env = process.env) {
  const provider = String(env.PAYMENT_PROVIDER || 'mock').trim().toLowerCase();
  const config = {
    provider,
    publicBaseUrl: String(env.PAYMENT_PUBLIC_BASE_URL || '').trim().replace(/\/+$/, ''),
    pelecard: {
      terminal: String(env.PELECARD_TERMINAL || '').trim(),
      user: String(env.PELECARD_USER || '').trim(),
      password: String(env.PELECARD_PASSWORD || ''),
      baseUrl: String(env.PELECARD_BASE_URL || 'https://gateway20.pelecard.biz').trim().replace(/\/+$/, ''),
    },
  };
  if (!['mock', 'pelecard', 'disabled'].includes(provider)) {
    throw new Error(`PAYMENT_PROVIDER לא מוכר: ${provider} (mock | pelecard | disabled)`);
  }
  if (provider === 'pelecard') {
    const missing = ['terminal', 'user', 'password'].filter(k => !config.pelecard[k]);
    if (missing.length) throw new Error(`חסרים משתני סביבה ל-PeleCard: ${missing.map(k => 'PELECARD_' + k.toUpperCase()).join(', ')}`);
  }
  return config;
}

/** חישוב הסכום לחיוב — מקור אמת אחד להחזרה ולחיוב. */
function computeLoanCharge(loan, today) {
  const isOverdue = today > loan.expected_return;
  let amount = 0;
  if (loan.loan_type === 'rental') {
    const days = Math.max(1, Math.round((new Date(today) - new Date(loan.loan_date)) / 86400000));
    amount = days * (loan.price_per_day || loan.rental_price_per_day || 0);
  } else if (isOverdue) {
    const overdueDays = Math.round((new Date(today) - new Date(loan.expected_return)) / 86400000);
    amount = overdueDays * (loan.overdue_price_per_day || 0);
  }
  return { amount: Math.round(amount * 100) / 100, isOverdue };
}

// ── ספק בדיקה ────────────────────────────────────────────────────────────────

const MOCK_CARDS = {
  approve: { last4: '4242', expiry: '12/30', holder: 'כרטיס בדיקה' },
  decline: { last4: '0002', expiry: '12/30', holder: 'כרטיס בדיקה (נדחה בחיוב)' },
};

function createMockProvider() {
  return {
    name: 'mock',
    isTest: true,
    async createTokenizeSession({ sessionId, publicBaseUrl }) {
      return { url: `${publicBaseUrl}/payment-gateway/mock?session=${encodeURIComponent(sessionId)}`, providerRef: sessionId };
    },
    async confirmTokenizeSession({ returnParams }) {
      const card = MOCK_CARDS[returnParams?.card];
      if (returnParams?.result !== 'ok' || !card) return { ok: false, error: 'התשלום בוטל בעמוד הבדיקה' };
      return { ok: true, token: `mock-${returnParams.card}-${randomBytes(6).toString('hex')}`, ...card };
    },
    async chargeToken({ token, amount }) {
      if (String(token).startsWith('mock-decline')) {
        return { ok: false, code: '033', message: 'הכרטיס סורב (כרטיס בדיקה שנדחה)' };
      }
      return { ok: true, transactionId: `MOCK-${Date.now()}`, approvalNumber: String(100000 + Math.floor(Math.random() * 900000)), amount };
    },
  };
}

// ── PeleCard ─────────────────────────────────────────────────────────────────
// ⚠️ שלד: שמות הנקודות והשדות נכתבו לפי תיעוד ציבורי ויש לאמת אותם מול התיעוד הרשמי
//    שתקבלו מ-PeleCard (Iframe V2 + חיוב בטוקן) ובמסוף בדיקות לפני הפעלה אמיתית.

function createPeleCardProvider(config, fetchImpl = globalThis.fetch) {
  const { terminal, user, password, baseUrl } = config;
  console.log('[PeleCard Provider] Initialized with terminal:', terminal?.slice(0, 4) + '***', 'user:', user?.slice(0, 1) + '***', 'baseUrl:', baseUrl);

  async function post(pathname, body) {
    const response = await fetchImpl(`${baseUrl}${pathname}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error(`PeleCard HTTP ${response.status}`);
    return response.json();
  }

  return {
    name: 'pelecard',
    isTest: false,
    async createTokenizeSession({ sessionId, publicBaseUrl }) {
      const back = `${publicBaseUrl}/payment-gateway/return?session=${encodeURIComponent(sessionId)}`;
      // TODO(PeleCard): לאמת — ActionType לשמירת כרטיס ללא חיוב (J2 = בדיקה בלבד), CreateToken, מטבע 1 = ש"ח
      const data = await post('/PaymentGW/init', {
        terminal, user, password,
        GoodURL: `${back}&result=ok`,
        ErrorURL: `${back}&result=error`,
        ActionType: 'J2',
        Currency: '1',
        Total: '0',
        CreateToken: 'True',
        Language: 'HE',
        ParamX: sessionId,
      });
      console.log('[PeleCard /init]', JSON.stringify({ statusCode: data?.StatusCode, hasURL: !!data?.URL, error: data?.Error || data?.ErrorMessage }));
      if (!data?.URL) throw new Error(`PeleCard: ${data?.Error?.ErrMsg || data?.ErrorMessage || 'לא התקבל עמוד תשלום'}`);
      return { url: data.URL, providerRef: data.ConfirmationKey || null };
    },
    async confirmTokenizeSession({ sessionId, returnParams }) {
      if (returnParams?.result !== 'ok') return { ok: false, error: 'שמירת הכרטיס לא הושלמה' };
      const transactionId = returnParams.PelecardTransactionId;
      if (!transactionId) return { ok: false, error: 'חסר מזהה עסקה מ-PeleCard' };
      // אימות מול השרת של PeleCard — לא סומכים על פרמטרים שהגיעו מהדפדפן
      // TODO(PeleCard): לאמת נתיב ושמות שדות של GetTransaction / ValidateByUniqueKey
      const data = await post('/PaymentGW/GetTransaction', { terminal, user, password, TransactionId: transactionId });
      const result = data?.ResultData;
      if (String(data?.StatusCode) !== '000' || !result) return { ok: false, error: data?.ErrorMessage || 'PeleCard לא אישר את שמירת הכרטיס' };
      if (result.AdditionalDetailsParamX && result.AdditionalDetailsParamX !== sessionId) return { ok: false, error: 'אי-התאמה בפרטי העסקה' };
      if (!result.Token) return { ok: false, error: 'PeleCard לא החזיר טוקן — יש לוודא שהמסוף מאופשר ליצירת טוקנים' };
      const last4 = String(result.CreditCardNumber || '').replace(/\D/g, '').slice(-4);
      const exp = String(result.CreditCardExpDate || '');
      return { ok: true, token: result.Token, last4, expiry: exp.length === 4 ? `${exp.slice(0, 2)}/${exp.slice(2)}` : exp, holder: '' };
    },
    async chargeToken({ token, amount, reference }) {
      // TODO(PeleCard): לאמת — DebitRegularType עם token, הסכום באגורות
      const data = await post('/services/DebitRegularType', {
        terminalNumber: terminal, user, password,
        token,
        total: String(Math.round(amount * 100)),
        currency: '1',
        paramX: reference,
      });
      if (String(data?.StatusCode) === '000') {
        return { ok: true, transactionId: data?.ResultData?.PelecardTransactionId || null, approvalNumber: data?.ResultData?.DebitApproveNumber || null, amount };
      }
      return { ok: false, code: String(data?.StatusCode || ''), message: data?.ErrorMessage || 'החיוב נדחה' };
    },
  };
}

function createPaymentProvider(config, fetchImpl) {
  if (config.provider === 'mock') return createMockProvider();
  if (config.provider === 'pelecard') return createPeleCardProvider(config.pelecard, fetchImpl);
  return null;
}

// ── שירות ────────────────────────────────────────────────────────────────────

function createPaymentService(db, provider, { now = () => new Date() } = {}) {
  const iso = () => now().toISOString();

  function getSession(id) {
    return db.prepare('SELECT * FROM payment_sessions WHERE id = ?').get(String(id || ''));
  }

  return {
    provider,

    async startTokenizeSession({ userId, publicBaseUrl }) {
      if (!provider) throw Object.assign(new Error('סליקה אינה פעילה במערכת'), { status: 503 });
      const id = randomBytes(24).toString('hex');
      db.prepare('INSERT INTO payment_sessions (id, provider, created_by, created_at) VALUES (?, ?, ?, ?)')
        .run(id, provider.name, userId ?? null, iso());
      try {
        const { url, providerRef } = await provider.createTokenizeSession({ sessionId: id, publicBaseUrl });
        db.prepare('UPDATE payment_sessions SET provider_ref = ? WHERE id = ?').run(providerRef ?? null, id);
        // הדף שחוזר מעמוד התשלום שייך לשרת שלנו — הדפדפן מקבל ממנו הודעה רק מהמקור הזה
        return { sessionId: id, url, returnOrigin: new URL(publicBaseUrl).origin, isTest: provider.isTest };
      } catch (error) {
        db.prepare("UPDATE payment_sessions SET status = 'failed', error = ? WHERE id = ?").run(String(error.message), id);
        throw Object.assign(new Error('לא ניתן לפתוח את עמוד התשלום כרגע'), { status: 502, cause: error });
      }
    },

    /** נקרא מעמוד החזרה הציבורי — שומר את הפרמטרים בלבד; האימות נעשה ב-confirm. */
    recordReturn(sessionId, params) {
      const session = getSession(sessionId);
      if (!session || session.status !== 'open') return false;
      db.prepare('UPDATE payment_sessions SET return_params = ? WHERE id = ?').run(JSON.stringify(params || {}), session.id);
      return true;
    },

    async confirmTokenizeSession(sessionId, userId) {
      const session = getSession(sessionId);
      if (!session) throw Object.assign(new Error('עסקה לא נמצאה'), { status: 404 });
      if (session.created_by != null && userId != null && session.created_by !== userId) {
        throw Object.assign(new Error('עסקה לא נמצאה'), { status: 404 });
      }
      if (session.status === 'completed') {
        const method = db.prepare('SELECT id, last4, expiry, holder FROM payment_methods WHERE id = ?').get(session.payment_method_id);
        return { paymentMethodId: method.id, last4: method.last4, expiry: method.expiry, holder: method.holder };
      }
      if (session.status !== 'open') throw Object.assign(new Error(session.error || 'העסקה נכשלה'), { status: 400 });
      if (now() - new Date(session.created_at) > SESSION_TTL_MS) {
        db.prepare("UPDATE payment_sessions SET status = 'failed', error = 'פג תוקף' WHERE id = ?").run(session.id);
        throw Object.assign(new Error('פג תוקף עמוד התשלום — נא לפתוח מחדש'), { status: 400 });
      }
      if (!session.return_params) throw Object.assign(new Error('שמירת הכרטיס עדיין לא הסתיימה'), { status: 409 });
      if (!provider || provider.name !== session.provider) throw Object.assign(new Error('ספק הסליקה השתנה — נא לפתוח מחדש'), { status: 409 });

      let result;
      try {
        result = await provider.confirmTokenizeSession({ sessionId: session.id, providerRef: session.provider_ref, returnParams: JSON.parse(session.return_params) });
      } catch (error) {
        throw Object.assign(new Error('לא ניתן לאמת את הכרטיס מול חברת האשראי כרגע'), { status: 502, cause: error });
      }
      if (!result.ok) {
        db.prepare("UPDATE payment_sessions SET status = 'failed', error = ?, completed_at = ? WHERE id = ?").run(result.error, iso(), session.id);
        throw Object.assign(new Error(result.error), { status: 400 });
      }
      const methodId = db.transaction(() => {
        const info = db.prepare('INSERT INTO payment_methods (provider, token, last4, expiry, holder, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .run(provider.name, result.token, result.last4 || null, result.expiry || null, result.holder || null, iso());
        db.prepare("UPDATE payment_sessions SET status = 'completed', payment_method_id = ?, completed_at = ? WHERE id = ?")
          .run(info.lastInsertRowid, iso(), session.id);
        return Number(info.lastInsertRowid);
      })();
      return { paymentMethodId: methodId, last4: result.last4 || '', expiry: result.expiry || '', holder: result.holder || '' };
    },

    getPaymentMethod(id) {
      return db.prepare('SELECT id, provider, last4, expiry, holder FROM payment_methods WHERE id = ?').get(Number(id));
    },

    /**
     * מחייב השאלה בסכום שהשרת חישב. מחזיר { ok, alreadyCharged?, transaction } או { ok:false, declined, message }.
     * חיוב כפול נמנע: השאלה שכבר חויבה לא מחויבת שוב, וחיוב שנמצא בתהליך חוסם ניסיון מקביל.
     */
    async chargeLoan({ loanId, amount, paymentMethodId, userId }) {
      if (!provider) throw Object.assign(new Error('סליקה אינה פעילה במערכת'), { status: 503 });
      const loan = db.prepare('SELECT id, payment_status, payment_method_id FROM loans WHERE id = ?').get(loanId);
      if (!loan) throw Object.assign(new Error('השאלה לא נמצאה'), { status: 404 });
      if (loan.payment_status === 'charged') return { ok: true, alreadyCharged: true };
      if (!(amount > 0)) throw Object.assign(new Error('אין סכום לחיוב'), { status: 400 });

      const methodId = paymentMethodId ?? loan.payment_method_id;
      const method = methodId != null ? db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(methodId) : null;
      if (!method) throw Object.assign(new Error('לא נשמר כרטיס אשראי להשאלה זו — יש לשמור כרטיס'), { status: 402, needsCard: true });
      if (method.provider !== provider.name) throw Object.assign(new Error('הכרטיס נשמר בספק סליקה אחר — יש לשמור כרטיס מחדש'), { status: 402, needsCard: true });

      const lock = db.transaction(() => {
        const busy = db.prepare("SELECT id FROM payment_transactions WHERE loan_id = ? AND status = 'processing' AND created_at > ?")
          .get(loanId, new Date(now() - CHARGE_LOCK_MS).toISOString());
        if (busy) return null;
        if (methodId !== loan.payment_method_id) db.prepare('UPDATE loans SET payment_method_id = ?, card_last4 = ?, card_expiry = ? WHERE id = ?').run(method.id, method.last4, method.expiry, loanId);
        return Number(db.prepare(`INSERT INTO payment_transactions (loan_id, payment_method_id, provider, amount, status, created_by, created_at)
          VALUES (?, ?, ?, ?, 'processing', ?, ?)`).run(loanId, method.id, provider.name, amount, userId ?? null, iso()).lastInsertRowid);
      })();
      if (lock == null) throw Object.assign(new Error('חיוב להשאלה זו כבר בתהליך'), { status: 409 });

      let result;
      try {
        result = await provider.chargeToken({ token: method.token, expiry: method.expiry, amount, reference: `LOAN-${loanId}` });
      } catch (error) {
        // לא ידוע אם החיוב עבר — משאירים לבדיקה ידנית ולא מנסים שוב אוטומטית
        db.prepare("UPDATE payment_transactions SET status = 'error', error_message = ?, completed_at = ? WHERE id = ?").run(String(error.message), iso(), lock);
        throw Object.assign(new Error('אין תשובה מחברת האשראי. לפני ניסיון נוסף יש לבדוק בממשק PeleCard שהחיוב לא עבר.'), { status: 502 });
      }
      if (!result.ok) {
        db.prepare("UPDATE payment_transactions SET status = 'declined', error_code = ?, error_message = ?, completed_at = ? WHERE id = ?")
          .run(result.code || null, result.message || null, iso(), lock);
        return { ok: false, declined: true, message: result.message || 'החיוב נדחה', last4: method.last4 };
      }
      db.transaction(() => {
        db.prepare("UPDATE payment_transactions SET status = 'approved', provider_txn_id = ?, approval_number = ?, completed_at = ? WHERE id = ?")
          .run(result.transactionId || null, result.approvalNumber || null, iso(), lock);
        db.prepare("UPDATE loans SET payment_status = 'charged' WHERE id = ?").run(loanId);
      })();
      return { ok: true, transaction: { id: lock, amount, approvalNumber: result.approvalNumber || null, last4: method.last4 } };
    },

    async chargeFeePayment({ chargeId, amount, paymentMethodId, userId }) {
      if (!provider) throw Object.assign(new Error('סליקה אינה פעילה במערכת'), { status: 503 });
      const charge = db.prepare('SELECT id, amount_agorot, payment_method_id FROM fee_charges WHERE id = ?').get(Number(chargeId));
      if (!charge) throw Object.assign(new Error('החיוב לא נמצא'), { status: 404 });
      if (!(amount > 0)) throw Object.assign(new Error('אין סכום לחיוב'), { status: 400 });

      const methodId = paymentMethodId ?? charge.payment_method_id;
      const method = methodId != null ? db.prepare('SELECT * FROM payment_methods WHERE id = ?').get(methodId) : null;
      if (!method) throw Object.assign(new Error('לא נשמר כרטיס אשראי — יש לשמור כרטיס'), { status: 402, needsCard: true });
      if (method.provider !== provider.name) throw Object.assign(new Error('הכרטיס נשמר בספק סליקה אחר — יש לשמור כרטיס מחדש'), { status: 402, needsCard: true });

      const lock = db.transaction(() => {
        const busy = db.prepare("SELECT id FROM fee_payment_charges WHERE charge_id = ? AND status = 'processing' AND created_at > ?")
          .get(chargeId, new Date(now() - CHARGE_LOCK_MS).toISOString());
        if (busy) return null;
        if (methodId !== charge.payment_method_id) db.prepare('UPDATE fee_charges SET payment_method_id = ? WHERE id = ?').run(method.id, chargeId);
        return Number(db.prepare(`INSERT INTO fee_payment_charges (charge_id, payment_method_id, provider, amount_agorot, status, created_by, created_at)
          VALUES (?, ?, ?, ?, 'processing', ?, ?)`).run(chargeId, method.id, provider.name, Math.round(amount * 100), userId ?? null, iso()).lastInsertRowid);
      })();
      if (lock == null) throw Object.assign(new Error('חיוב לתלמידה זו כבר בתהליך'), { status: 409 });

      let result;
      try {
        result = await provider.chargeToken({ token: method.token, expiry: method.expiry, amount, reference: `CHARGE-${chargeId}` });
      } catch (error) {
        db.prepare("UPDATE fee_payment_charges SET status = 'error', error_message = ?, completed_at = ? WHERE id = ?").run(String(error.message), iso(), lock);
        throw Object.assign(new Error('אין תשובה מחברת האשראי. לפני ניסיון נוסף יש לבדוק בממשק PeleCard שהחיוב לא עבר.'), { status: 502 });
      }
      if (!result.ok) {
        db.prepare("UPDATE fee_payment_charges SET status = 'declined', error_code = ?, error_message = ?, completed_at = ? WHERE id = ?")
          .run(result.code || null, result.message || null, iso(), lock);
        return { ok: false, declined: true, message: result.message || 'החיוב נדחה', last4: method.last4 };
      }
      db.transaction(() => {
        db.prepare("UPDATE fee_payment_charges SET status = 'approved', provider_txn_id = ?, approval_number = ?, completed_at = ? WHERE id = ?")
          .run(result.transactionId || null, result.approvalNumber || null, iso(), lock);
        db.prepare("INSERT INTO fee_payments (charge_id, amount_agorot, method, paid_at, created_by, created_at) VALUES (?, ?, 'credit', ?, ?, ?)")
          .run(chargeId, Math.round(amount * 100), new Date().toISOString().slice(0, 10), userId ?? null, iso());
      })();
      return { ok: true, transaction: { id: lock, amount, approvalNumber: result.approvalNumber || null, last4: method.last4 } };
    },

    listTransactions(loanId) {
      return db.prepare(`SELECT id, amount, status, approval_number, error_message, created_at FROM payment_transactions
        WHERE loan_id = ? ORDER BY id DESC`).all(loanId);
    },
  };
}

// ── עמודים ציבוריים (בתוך ה-iframe) ─────────────────────────────────────────

const pageStyle = `body{font-family:'Segoe UI',Arial,sans-serif;direction:rtl;margin:0;padding:24px;background:#f8fafc;color:#1f2937}
.box{max-width:420px;margin:0 auto;background:#fff;border-radius:14px;padding:22px;box-shadow:0 6px 20px rgba(15,23,42,.08)}
.tag{display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:4px 12px;font-weight:700;font-size:13px}
button{width:100%;padding:12px;margin-top:10px;border:0;border-radius:10px;font:inherit;font-weight:700;cursor:pointer}
.ok{background:#0d9488;color:#fff}.bad{background:#fee2e2;color:#991b1b}.cancel{background:#e5e7eb}`;

// Demo mode: a page that looks like a secure payment gateway, without any real company's name.
// The fields are fixed and locked, so no real card details can be entered or sent.
function demoGatewayPage(link, orgName) {
  const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  return `<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>שער תשלום מאובטח (הדגמה)</title><style>${pageStyle}
body{padding:12px}
.gw{max-width:440px;margin:0 auto;background:#fff;border-radius:16px;box-shadow:0 10px 30px rgba(15,23,42,.12);overflow:hidden}
.gw-head{display:flex;align-items:center;justify-content:space-between;padding:14px 20px;background:#0f172a;color:#fff}
.gw-brand{display:flex;align-items:center;gap:8px;font-weight:800}
.gw-lock{display:grid;place-items:center;width:28px;height:28px;border-radius:8px;background:#22c55e}
.gw-secure{font-size:12px;color:#cbd5e1}
.gw-body{padding:14px 18px}
.gw-demo{display:block;text-align:center;background:#fef3c7;color:#92400e;border-radius:10px;padding:6px;font-size:12.5px;font-weight:700;margin-bottom:12px}
.gw-sum{display:flex;justify-content:space-between;padding:12px 14px;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:6px;font-size:14px}
.gw-sum strong{font-size:15px}
label{display:block;font-size:13px;color:#475569;font-weight:600;margin:8px 0 5px}
.field{padding:9px 12px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc;color:#0f172a;direction:ltr;text-align:left;font-size:15px;letter-spacing:1px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.cards{display:flex;gap:6px;justify-content:flex-start;margin-top:8px}
.cards span{font-size:11px;font-weight:800;border:1px solid #e2e8f0;border-radius:6px;padding:3px 7px;color:#334155;background:#fff}
.pay{width:100%;padding:13px;margin-top:14px;border:0;border-radius:12px;font:inherit;font-size:16px;font-weight:800;cursor:pointer;background:linear-gradient(135deg,#16a34a,#15803d);color:#fff;box-shadow:0 8px 18px rgba(22,163,74,.3)}
.links{display:flex;justify-content:space-between;margin-top:12px;font-size:13px}
.links a{color:#64748b;cursor:pointer;text-decoration:underline}
.gw-cancel{flex:none;width:auto;margin:0;border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:8px;padding:6px 16px;font:inherit;font-weight:600;cursor:pointer}.gw-cancel:hover{background:#f1f5f9}
.links{align-items:center}
.foot{margin-top:12px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:11.5px;color:#94a3b8;text-align:center;line-height:1.6}
</style></head>
<body><div class="gw">
<div class="gw-head"><div class="gw-brand"><span class="gw-lock">&#128274;</span>שער תשלום מאובטח</div><span class="gw-secure">SSL · PCI DSS</span></div>
<div class="gw-body">
<span class="gw-demo">הדגמה בלבד: אין חיוב אמיתי, ופרטי כרטיס לא נאספים</span>
<div class="gw-sum"><span>${escapeHtml(orgName)} · שמירת כרטיס לחיוב בהחזרה</span><strong>&#8362;0.00</strong></div>
<label>מספר כרטיס</label><div class="field">4242 4242 4242 4242</div>
<div class="row"><div><label>תוקף</label><div class="field">12 / 29</div></div><div><label>CVV</label><div class="field">&bull;&bull;&bull;</div></div></div>
<label>שם בעל הכרטיס</label><div class="field" style="direction:rtl;text-align:right;letter-spacing:0">ישראלה ישראלי</div>
<button class="pay" onclick="location.href='${link('approve', 'ok')}'">תשלום מאובטח</button>
<div class="links"><a onclick="location.href='${link('decline', 'ok')}'">הדגמת כרטיס שנדחה</a><button type="button" class="gw-cancel" onclick="location.href='${link('', 'cancel')}'">ביטול</button></div>
<div class="foot">במערכת האמיתית כאן נפתח העמוד המאובטח של חברת הסליקה. מספר הכרטיס לא עובר דרך המערכת, ונשמר רק אסימון (token) לחיוב.</div>
</div></div></body></html>`;
}

function registerPublicPaymentPages(app, service) {
  // דף בדיקה — אין בו שדות כרטיס, רק בחירה בין תרחישים
  app.get('/payment-gateway/mock', (req, res) => {
    const session = String(req.query.session || '');
    if (!service.provider || service.provider.name !== 'mock' || !SESSION_ID_PATTERN.test(session)) return res.status(404).send('Not found');
    const link = (card, result) => `/payment-gateway/return?session=${encodeURIComponent(session)}&result=${result}${card ? `&card=${card}` : ''}`;
    if (isDemoMode()) return res.set('Cache-Control', 'no-store').type('html').send(demoGatewayPage(link, getBranding().name));
    res.set('Cache-Control', 'no-store').type('html').send(`<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>מצב בדיקה</title><style>${pageStyle}</style></head>
<body><div class="box"><span class="tag">מצב בדיקה — אין חיוב אמיתי</span>
<h2>שמירת כרטיס אשראי</h2><p>כאן יופיע עמוד התשלום המאובטח של PeleCard. בחרי תרחיש לבדיקה:</p>
<button class="ok" onclick="location.href='${link('approve', 'ok')}'">כרטיס בדיקה ****4242 (החיוב יאושר)</button>
<button class="bad" onclick="location.href='${link('decline', 'ok')}'">כרטיס בדיקה ****0002 (החיוב יידחה)</button>
<button class="cancel" onclick="location.href='${link('', 'cancel')}'">ביטול</button></div></body></html>`);
  });

  // לכאן חוזר ה-iframe מעמוד התשלום; מודיע לחלון האב ולא חושף נתונים
  app.get('/payment-gateway/return', (req, res) => {
    const session = String(req.query.session || '');
    if (!SESSION_ID_PATTERN.test(session)) return res.status(404).send('Not found');
    const params = {};
    for (const [key, value] of Object.entries(req.query)) {
      if (key !== 'session' && typeof value === 'string') params[key] = value.slice(0, 500);
    }
    const recorded = service.recordReturn(session, params);
    const status = recorded && params.result === 'ok' ? 'returned' : 'cancelled';
    const message = JSON.stringify({ type: 'studio-payment', sessionId: session, status });
    res.set('Cache-Control', 'no-store').type('html').send(`<!DOCTYPE html><html lang="he" dir="rtl"><head><meta charset="utf-8"><style>${pageStyle}</style></head>
<body><div class="box"><p>${status === 'returned' ? 'מאמתת את הכרטיס...' : 'הפעולה בוטלה.'}</p></div>
<script>(window.parent!==window?window.parent:window.opener)?.postMessage(${message.replace(/</g, '\\u003c')}, '*');</script></body></html>`);
  });
}

module.exports = {
  initializePaymentSchema,
  paymentConfigFromEnv,
  computeLoanCharge,
  createMockProvider,
  createPeleCardProvider,
  createPaymentProvider,
  createPaymentService,
  registerPublicPaymentPages,
};
