'use strict';

/**
 * תשלומי תלמידות (פרקטיקום, סיור, חומרים וכו') — מעקב בלבד, בלי סליקה.
 *
 *   fees          — תשלום: שם, סכום, תיאור.
 *   fee_charges   — מי צריכה לשלם ואיזה סכום (נקבע ביצירה לפי מסלול/שנה + הוספה/הסרה ידנית).
 *   fee_payments  — תשלומים שנרשמו בפועל (אפשר כמה תשלומים חלקיים לכל תלמידה).
 *
 * כל הסכומים נשמרים באגורות (מספר שלם) כדי למנוע שגיאות עיגול; ה-API עובד בשקלים.
 */

const { splitTrackValues } = require('./database-report');

const PAYMENT_METHODS = {
  cash: 'מזומן',
  check: 'צ\'ק',
  transfer: 'העברה בנקאית',
  credit: 'אשראי',
  other: 'אחר',
};

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

function toAgorot(value) {
  const number = typeof value === 'string' ? Number(value.replace(/[,₪\s]/g, '')) : Number(value);
  if (!Number.isFinite(number)) return NaN;
  return Math.round(number * 100);
}

const israelDateFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' });
const israelDate = date => israelDateFormat.format(date);

const toShekels = agorot => Math.round(Number(agorot || 0)) / 100;

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function initializeStudentFees(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS fees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT,
      amount_agorot INTEGER NOT NULL CHECK (amount_agorot > 0),
      created_by INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS fee_charges (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fee_id INTEGER NOT NULL REFERENCES fees(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL,
      amount_agorot INTEGER NOT NULL CHECK (amount_agorot > 0),
      created_at TEXT NOT NULL,
      UNIQUE (fee_id, student_id)
    );
    CREATE TABLE IF NOT EXISTS fee_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      charge_id INTEGER NOT NULL REFERENCES fee_charges(id) ON DELETE CASCADE,
      amount_agorot INTEGER NOT NULL CHECK (amount_agorot > 0),
      method TEXT NOT NULL CHECK (method IN ('cash', 'check', 'transfer', 'credit', 'other')),
      paid_at TEXT NOT NULL,
      note TEXT,
      created_by INTEGER,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fee_charges_student ON fee_charges(student_id);
    CREATE INDEX IF NOT EXISTS idx_fee_payments_charge ON fee_payments(charge_id);
  `);
}

function studentMatchesTarget(student, target) {
  const track = String(target?.track || '').trim();
  const year = String(target?.year || '').trim();
  if (!track) return false;
  if (!splitTrackValues(student.track).includes(track)) return false;
  return !year || String(student.year || '').trim() === year;
}

function createStudentFees(db, { now = () => new Date() } = {}) {
  const iso = () => now().toISOString();

  function allStudents() {
    return db.prepare('SELECT id, name, id_number, track, year, phone FROM students').all();
  }

  /** קבוצות לבחירה: כל צירוף מסלול+שנה שקיים אצל תלמידות, עם מספר התלמידות. */
  function listGroups() {
    const counts = new Map();
    for (const student of allStudents()) {
      const year = String(student.year || '').trim();
      for (const track of splitTrackValues(student.track)) {
        const key = `${track}\u0000${year}`;
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
    return [...counts.entries()]
      .map(([key, count]) => { const [track, year] = key.split('\u0000'); return { track, year, count }; })
      .sort((a, b) => a.track.localeCompare(b.track, 'he') || a.year.localeCompare(b.year, 'he'));
  }

  /** חיפוש תלמידה להוספה ידנית — לפי מילים בשם (בכל סדר) או ת.ז. */
  function searchStudents(query, limit = 20) {
    const words = String(query || '').trim().toLocaleLowerCase('he').split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    return allStudents()
      .filter(student => {
        const name = String(student.name || '').toLocaleLowerCase('he');
        return words.every(word => name.includes(word)) || (words.length === 1 && String(student.id_number || '').includes(words[0]));
      })
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'))
      .slice(0, limit)
      .map(({ id, name, id_number, track, year }) => ({ id, name, id_number, track, year }));
  }

  /** מי תחויב: תלמידות הקבוצות שנבחרו, פחות שהוסרו, ועוד שנוספו ידנית. */
  function resolveStudents({ targets = [], includeStudentIds = [], excludeStudentIds = [] } = {}) {
    const exclude = new Set(excludeStudentIds.map(Number));
    const include = new Set(includeStudentIds.map(Number));
    return allStudents()
      .filter(student => !exclude.has(student.id)
        && (include.has(student.id) || targets.some(target => studentMatchesTarget(student, target))))
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'he'));
  }

  function validateFeeFields({ title, amount }) {
    const cleanTitle = String(title || '').trim();
    if (!cleanTitle) throw httpError(400, 'נא להזין שם לתשלום');
    if (cleanTitle.length > 120) throw httpError(400, 'שם התשלום ארוך מדי');
    const agorot = toAgorot(amount);
    if (!(agorot > 0)) throw httpError(400, 'נא להזין סכום חיובי');
    if (agorot > 100_000_000) throw httpError(400, 'הסכום גבוה מדי');
    return { cleanTitle, agorot };
  }

  function getFeeRow(feeId) {
    const fee = db.prepare('SELECT * FROM fees WHERE id = ?').get(Number(feeId));
    if (!fee) throw httpError(404, 'התשלום לא נמצא');
    return fee;
  }

  function paidByCharge(feeId) {
    return new Map(db.prepare(`
      SELECT c.id, COALESCE(SUM(p.amount_agorot), 0) AS paid
      FROM fee_charges c LEFT JOIN fee_payments p ON p.charge_id = c.id
      WHERE c.fee_id = ? GROUP BY c.id
    `).all(feeId).map(row => [row.id, row.paid]));
  }

  function statusOf(amount, paid) {
    if (paid >= amount) return 'paid';
    return paid > 0 ? 'partial' : 'unpaid';
  }

  return {
    PAYMENT_METHODS,
    listGroups,
    resolveStudents,
    searchStudents,

    createFee({ title, amount, description, targets, includeStudentIds, excludeStudentIds, userId }) {
      const { cleanTitle, agorot } = validateFeeFields({ title, amount });
      const students = resolveStudents({ targets, includeStudentIds, excludeStudentIds });
      if (!students.length) throw httpError(400, 'לא נבחרו תלמידות לתשלום');
      return db.transaction(() => {
        const stamp = iso();
        const feeId = Number(db.prepare('INSERT INTO fees (title, description, amount_agorot, created_by, created_at) VALUES (?, ?, ?, ?, ?)')
          .run(cleanTitle, String(description || '').trim() || null, agorot, userId ?? null, stamp).lastInsertRowid);
        const insert = db.prepare('INSERT INTO fee_charges (fee_id, student_id, amount_agorot, created_at) VALUES (?, ?, ?, ?)');
        for (const student of students) insert.run(feeId, student.id, agorot, stamp);
        return { id: feeId, studentCount: students.length };
      })();
    },

    listFees() {
      return db.prepare(`
        SELECT f.id, f.title, f.description, f.amount_agorot, f.created_at,
          COUNT(c.id) AS student_count,
          COALESCE(SUM(c.amount_agorot), 0) AS expected,
          COALESCE(SUM(MIN(COALESCE(cp.paid, 0), c.amount_agorot)), 0) AS collected,
          COALESCE(SUM(CASE WHEN COALESCE(cp.paid, 0) >= c.amount_agorot THEN 1 ELSE 0 END), 0) AS paid_count
        FROM fees f
        LEFT JOIN fee_charges c ON c.fee_id = f.id
        LEFT JOIN (SELECT charge_id, SUM(amount_agorot) AS paid FROM fee_payments GROUP BY charge_id) cp ON cp.charge_id = c.id
        GROUP BY f.id ORDER BY f.created_at DESC, f.id DESC
      `).all().map(row => ({
        id: row.id, title: row.title, description: row.description, created_at: row.created_at,
        amount: toShekels(row.amount_agorot),
        student_count: row.student_count, paid_count: row.paid_count,
        expected: toShekels(row.expected), collected: toShekels(row.collected),
        outstanding: toShekels(row.expected - row.collected),
      }));
    },

    getFee(feeId) {
      const fee = getFeeRow(feeId);
      const paid = paidByCharge(fee.id);
      const payments = db.prepare(`
        SELECT p.id, p.charge_id, p.amount_agorot, p.method, p.paid_at, p.note, p.created_at, u.name AS recorded_by
        FROM fee_payments p JOIN fee_charges c ON c.id = p.charge_id
        LEFT JOIN users u ON u.id = p.created_by
        WHERE c.fee_id = ? ORDER BY p.paid_at, p.id
      `).all(fee.id);
      const byCharge = new Map();
      for (const payment of payments) {
        if (!byCharge.has(payment.charge_id)) byCharge.set(payment.charge_id, []);
        byCharge.get(payment.charge_id).push({
          id: payment.id, amount: toShekels(payment.amount_agorot), method: payment.method,
          method_label: PAYMENT_METHODS[payment.method], paid_at: payment.paid_at, note: payment.note,
          recorded_by: payment.recorded_by || null,
        });
      }
      const rows = db.prepare(`
        SELECT c.id AS charge_id, c.student_id, c.amount_agorot, s.name, s.id_number, s.track, s.year, s.phone
        FROM fee_charges c LEFT JOIN students s ON s.id = c.student_id
        WHERE c.fee_id = ?
      `).all(fee.id).map(row => {
        const paidAgorot = paid.get(row.charge_id) || 0;
        return {
          charge_id: row.charge_id, student_id: row.student_id,
          name: row.name || '(תלמידה שנמחקה)', id_number: row.id_number || '', track: row.track || '', year: row.year || '', phone: row.phone || '',
          amount: toShekels(row.amount_agorot), paid: toShekels(paidAgorot),
          balance: toShekels(Math.max(0, row.amount_agorot - paidAgorot)),
          status: statusOf(row.amount_agorot, paidAgorot),
          payments: byCharge.get(row.charge_id) || [],
        };
      }).sort((a, b) => a.name.localeCompare(b.name, 'he'));
      return {
        id: fee.id, title: fee.title, description: fee.description, created_at: fee.created_at,
        amount: toShekels(fee.amount_agorot), students: rows,
      };
    },

    updateFee(feeId, { title, description, amount }) {
      const fee = getFeeRow(feeId);
      const { cleanTitle, agorot } = validateFeeFields({ title: title ?? fee.title, amount: amount ?? toShekels(fee.amount_agorot) });
      db.transaction(() => {
        if (agorot !== fee.amount_agorot) {
          const paid = paidByCharge(fee.id);
          const maxPaid = Math.max(0, ...paid.values());
          if (maxPaid > agorot) throw httpError(409, `יש תלמידה ששילמה ${toShekels(maxPaid)} ₪ — לא ניתן להוריד את הסכום מתחת לזה`);
          db.prepare('UPDATE fee_charges SET amount_agorot = ? WHERE fee_id = ?').run(agorot, fee.id);
        }
        db.prepare('UPDATE fees SET title = ?, description = ?, amount_agorot = ? WHERE id = ?')
          .run(cleanTitle, description === undefined ? fee.description : (String(description || '').trim() || null), agorot, fee.id);
      })();
    },

    deleteFee(feeId) {
      const fee = getFeeRow(feeId);
      const hasPayments = db.prepare('SELECT 1 FROM fee_payments p JOIN fee_charges c ON c.id = p.charge_id WHERE c.fee_id = ? LIMIT 1').get(fee.id);
      if (hasPayments) throw httpError(409, 'כבר נרשמו תשלומים — יש למחוק אותם קודם');
      db.transaction(() => {
        db.prepare('DELETE FROM fee_charges WHERE fee_id = ?').run(fee.id);
        db.prepare('DELETE FROM fees WHERE id = ?').run(fee.id);
      })();
    },

    addStudents(feeId, studentIds) {
      const fee = getFeeRow(feeId);
      const ids = [...new Set((studentIds || []).map(Number).filter(Number.isInteger))];
      if (!ids.length) throw httpError(400, 'לא נבחרו תלמידות');
      const exists = db.prepare('SELECT 1 FROM students WHERE id = ?');
      const insert = db.prepare('INSERT OR IGNORE INTO fee_charges (fee_id, student_id, amount_agorot, created_at) VALUES (?, ?, ?, ?)');
      return db.transaction(() => {
        let added = 0;
        for (const id of ids) {
          if (!exists.get(id)) continue;
          added += insert.run(fee.id, id, fee.amount_agorot, iso()).changes;
        }
        return { added };
      })();
    },

    removeStudent(feeId, studentId) {
      const fee = getFeeRow(feeId);
      const charge = db.prepare('SELECT id FROM fee_charges WHERE fee_id = ? AND student_id = ?').get(fee.id, Number(studentId));
      if (!charge) throw httpError(404, 'התלמידה לא ברשימת התשלום');
      if (db.prepare('SELECT 1 FROM fee_payments WHERE charge_id = ? LIMIT 1').get(charge.id)) {
        throw httpError(409, 'לתלמידה כבר נרשם תשלום — יש למחוק אותו קודם');
      }
      db.prepare('DELETE FROM fee_charges WHERE id = ?').run(charge.id);
    },

    recordPayment(chargeId, { amount, method, paid_at: paidAt, note, userId }) {
      const charge = db.prepare('SELECT * FROM fee_charges WHERE id = ?').get(Number(chargeId));
      if (!charge) throw httpError(404, 'החיוב לא נמצא');
      const agorot = toAgorot(amount);
      if (!(agorot > 0)) throw httpError(400, 'נא להזין סכום חיובי');
      if (!PAYMENT_METHODS[method]) throw httpError(400, 'אמצעי תשלום לא תקין');
      const today = israelDate(now());
      const date = paidAt || today;
      if (!isValidDate(date)) throw httpError(400, 'תאריך לא תקין');
      if (date > today) throw httpError(400, 'תאריך התשלום לא יכול להיות בעתיד');
      return db.transaction(() => {
        const paid = db.prepare('SELECT COALESCE(SUM(amount_agorot), 0) AS paid FROM fee_payments WHERE charge_id = ?').get(charge.id).paid;
        const balance = charge.amount_agorot - paid;
        if (balance <= 0) throw httpError(409, 'התשלום כבר שולם במלואו');
        if (agorot > balance) throw httpError(400, `הסכום גבוה מהיתרה (${toShekels(balance)} ₪)`);
        const id = Number(db.prepare(`INSERT INTO fee_payments (charge_id, amount_agorot, method, paid_at, note, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(charge.id, agorot, method, date, String(note || '').trim().slice(0, 300) || null, userId ?? null, iso()).lastInsertRowid);
        return { id, balance: toShekels(balance - agorot) };
      })();
    },

    deletePayment(paymentId) {
      const info = db.prepare('DELETE FROM fee_payments WHERE id = ?').run(Number(paymentId));
      if (!info.changes) throw httpError(404, 'התשלום לא נמצא');
    },

    /** כל התשלומים של תלמידה אחת — לכרטיס התלמידה */
    studentFees(studentId) {
      return db.prepare(`
        SELECT f.id AS fee_id, f.title, c.id AS charge_id, c.amount_agorot,
          COALESCE((SELECT SUM(amount_agorot) FROM fee_payments WHERE charge_id = c.id), 0) AS paid
        FROM fee_charges c JOIN fees f ON f.id = c.fee_id
        WHERE c.student_id = ? ORDER BY f.created_at DESC, f.id DESC
      `).all(Number(studentId)).map(row => ({
        fee_id: row.fee_id, charge_id: row.charge_id, title: row.title,
        amount: toShekels(row.amount_agorot), paid: toShekels(row.paid),
        balance: toShekels(Math.max(0, row.amount_agorot - row.paid)),
        status: statusOf(row.amount_agorot, row.paid),
      }));
    },
  };
}

function registerStudentFeeRoutes(app, db, { logActivity, paymentService } = {}) {
  const fees = createStudentFees(db);
  console.log('[StudentFeeRoutes] paymentService:', !!paymentService, 'provider:', paymentService?.provider?.name);
  const handle = fn => (req, res) => {
    try {
      res.json(fn(req) ?? { success: true });
    } catch (error) {
      if (!error.status) console.error('Student fees error:', error);
      res.status(error.status || 500).json({ error: error.status ? error.message : 'שגיאה בשרת' });
    }
  };
  const ids = value => (Array.isArray(value) ? value : []).map(Number).filter(Number.isInteger);
  const targets = value => (Array.isArray(value) ? value : [])
    .map(t => ({ track: String(t?.track || '').trim(), year: String(t?.year || '').trim() }))
    .filter(t => t.track);

  app.get('/api/fees', handle(() => fees.listFees()));
  app.get('/api/fees/groups', handle(() => fees.listGroups()));
  app.get('/api/fees/methods', handle(() => PAYMENT_METHODS));
  app.get('/api/fees/student-search', handle(req => fees.searchStudents(req.query.q)));
  app.get('/api/fees/by-student/:studentId', handle(req => fees.studentFees(req.params.studentId)));
  app.post('/api/fees/preview', handle(req => fees.resolveStudents({
    targets: targets(req.body?.targets), includeStudentIds: ids(req.body?.include_student_ids), excludeStudentIds: ids(req.body?.exclude_student_ids),
  })));
  app.post('/api/fees', handle(req => {
    const result = fees.createFee({
      title: req.body?.title, amount: req.body?.amount, description: req.body?.description,
      targets: targets(req.body?.targets), includeStudentIds: ids(req.body?.include_student_ids), excludeStudentIds: ids(req.body?.exclude_student_ids),
      userId: req.user?.id,
    });
    logActivity?.(req.user.id, `יצרה תשלום "${String(req.body.title).trim()}" ל-${result.studentCount} תלמידות`, 'fees', result.id, '');
    return result;
  }));
  app.get('/api/fees/:id', handle(req => fees.getFee(req.params.id)));
  app.put('/api/fees/:id', handle(req => fees.updateFee(req.params.id, {
    title: req.body?.title, description: req.body?.description, amount: req.body?.amount,
  })));
  app.delete('/api/fees/:id', handle(req => fees.deleteFee(req.params.id)));
  app.post('/api/fees/:id/students', handle(req => fees.addStudents(req.params.id, ids(req.body?.student_ids))));
  app.delete('/api/fees/:id/students/:studentId', handle(req => fees.removeStudent(req.params.id, req.params.studentId)));
  app.post('/api/fees/charges/:chargeId/payments', handle(req => fees.recordPayment(req.params.chargeId, {
    amount: req.body?.amount, method: req.body?.method, paid_at: req.body?.paid_at, note: req.body?.note, userId: req.user?.id,
  })));
  app.delete('/api/fees/payments/:paymentId', handle(req => fees.deletePayment(req.params.paymentId)));

  if (paymentService?.provider) {
    console.log('[StudentFeeRoutes] Registering payment routes...');
    app.get('/api/fees/payment-config', (req, res) => {
      console.log('[PaymentConfig] GET /api/fees/payment-config called');
      res.json({ provider: paymentService.provider?.name || 'disabled', enabled: !!paymentService.provider, isTest: paymentService.provider?.isTest });
    });
    app.post('/api/fees/charges/:chargeId/payment-sessions', async (req, res) => {
      try {
        res.json(await paymentService.startTokenizeSession({ chargeId: Number(req.params.chargeId), userId: req.user?.id, publicBaseUrl: req.body?.publicBaseUrl }));
      } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
      }
    });
    app.post('/api/fees/charges/:chargeId/confirm-payment', async (req, res) => {
      try {
        res.json(await paymentService.confirmTokenizeSession(req.body?.sessionId, req.user?.id));
      } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
      }
    });
    app.post('/api/fees/charges/:chargeId/charge', async (req, res) => {
      try {
        const charge = db.prepare('SELECT id, amount_agorot FROM fee_charges WHERE id = ?').get(Number(req.params.chargeId));
        if (!charge) return res.status(404).json({ error: 'החיוב לא נמצא' });
        const amount = Number(req.body?.amount) || (charge.amount_agorot / 100);
        const result = await paymentService.chargeFeePayment({
          chargeId: Number(req.params.chargeId),
          amount,
          paymentMethodId: req.body?.paymentMethodId,
          userId: req.user?.id,
        });
        logActivity?.(req.user.id, `חייבה תשלום תלמידה: ${amount} ₪`, 'fees', Number(req.params.chargeId), result.transaction?.approvalNumber);
        res.json(result);
      } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
      }
    });
  }

  return fees;
}

module.exports = { initializeStudentFees, createStudentFees, registerStudentFeeRoutes, studentMatchesTarget, toAgorot, PAYMENT_METHODS };
