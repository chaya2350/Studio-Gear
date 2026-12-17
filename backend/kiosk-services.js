// שירותי עצמה לתלמידה בעמדת הקיוסק: בקשת אישור, רישום להשלמת מבחן ותשלום חיובים.
// הנתיבים תחת /api/kiosk ומוגבלים להרשאת "ציוד" (ראו permissions.js), כך שעמדת קיוסק
// לא צריכה הרשאות אישורים/מבחנים/תשלומים מלאות כדי לבצע את הפעולות המצומצמות האלה.

function initializeKiosk(db) {
  const examCols = db.prepare('PRAGMA table_info(exams)').all().map((c) => c.name);
  if (!examCols.includes('open_registration')) {
    db.exec('ALTER TABLE exams ADD COLUMN open_registration INTEGER NOT NULL DEFAULT 0');
  }
}

// תאריך היום בישראל בפורמט YYYY-MM-DD
function todayIsrael() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

function fail(status, message, extra = {}) {
  return Object.assign(new Error(message), { status, ...extra });
}

function registerKioskRoutes(app, db, { sendNotification, encodeExamCode, paymentService } = {}) {
  initializeKiosk(db);

  const route = (fn) => async (req, res) => {
    try {
      const result = await fn(req);
      res.json(result ?? { ok: true });
    } catch (error) {
      if (!error.status) console.error('Kiosk error:', error);
      res.status(error.status || 500).json({
        error: error.status ? error.message : 'שגיאה בשרת',
        ...(error.needsCard ? { needsCard: true } : {}),
      });
    }
  };

  const findStudent = (idNumber) => {
    const id = String(idNumber || '').trim().replace(/^STU-/i, '');
    if (!id) throw fail(400, 'נא להזין תעודת זהות');
    const student = db.prepare('SELECT id, id_number, name FROM students WHERE id_number = ?').get(id);
    if (!student) throw fail(404, 'התלמידה לא נמצאה במערכת');
    return student;
  };

  // ── בקשת אישור ──────────────────────────────────────────────
  app.get('/api/kiosk/approval-types', route(() =>
    db.prepare('SELECT id, name FROM approval_types ORDER BY id').all()
  ));

  app.post('/api/kiosk/approval-requests', route((req) => {
    const student = findStudent(req.body?.id_number);
    const type = db.prepare('SELECT id, name FROM approval_types WHERE id = ?').get(Number(req.body?.approval_type_id));
    if (!type) throw fail(404, 'סוג האישור לא נמצא');

    const open = db.prepare(`
      SELECT id FROM approval_requests
      WHERE approval_type_id = ? AND student_id_number = ? AND status IN ('pending','approved')
    `).get(type.id, student.id_number);
    if (open) throw fail(409, 'כבר קיימת בקשה פתוחה לאישור הזה');

    const result = db.prepare(`
      INSERT INTO approval_requests (approval_type_id, student_id_number, requester_note, created_by)
      VALUES (?, ?, ?, ?)
    `).run(type.id, student.id_number, 'הוגש מהקיוסק', req.user?.id ?? null);

    // התראה למזכירות ולמנהלות שיכולות לאשר
    const reviewers = db.prepare(`
      SELECT u.id FROM users u JOIN role_permissions rp ON rp.role_key = u.role
      WHERE rp.permission_key = 'approvals' AND rp.action = 'edit' AND rp.enabled = 1 AND u.active = 1
    `).all();
    for (const reviewer of reviewers) {
      Promise.resolve(sendNotification?.(db, reviewer.id, {
        type: 'page_access_requests',
        title: 'בקשת אישור חדשה מהקיוסק',
        body: `${student.name} ביקשה ${type.name}`,
        url: '/approvals/workflow',
      })).catch(() => {});
    }
    return { id: Number(result.lastInsertRowid), approval_type: type.name };
  }));

  // ── רישום להשלמת מבחן ──────────────────────────────────────
  // מבחן מופיע בקיוסק רק אם המזכירה פתחה לו הרשמה, והוא עדיין לא עבר.
  app.get('/api/kiosk/exams/:idNumber', route((req) => {
    const student = findStudent(req.params.idNumber);
    return db.prepare(`
      SELECT e.id, e.name, e.subject, e.exam_date, e.start_time, e.end_time
      FROM exams e
      WHERE e.open_registration = 1
        AND (e.exam_date IS NULL OR e.exam_date >= ?)
        AND NOT EXISTS (SELECT 1 FROM exam_codes c WHERE c.exam_id = e.id AND c.id_number = ?)
      ORDER BY e.exam_date, e.start_time
    `).all(todayIsrael(), student.id_number);
  }));

  app.post('/api/kiosk/exams/:examId/register', route((req) => {
    const student = findStudent(req.body?.id_number);
    const exam = db.prepare('SELECT id, name, open_registration, exam_date FROM exams WHERE id = ?')
      .get(Number(req.params.examId));
    if (!exam || !exam.open_registration) throw fail(404, 'ההרשמה למבחן הזה אינה פתוחה');
    if (exam.exam_date && exam.exam_date < todayIsrael()) throw fail(400, 'המבחן כבר עבר');

    const already = db.prepare('SELECT code FROM exam_codes WHERE exam_id = ? AND id_number = ?').get(exam.id, student.id_number);
    if (already) throw fail(409, 'כבר רשומה למבחן הזה');

    db.prepare('INSERT INTO exam_codes (code, exam_id, id_number) VALUES (?, ?, ?)')
      .run(encodeExamCode(exam.id, student.id_number), exam.id, student.id_number);
    return { ok: true, exam_name: exam.name };
  }));

  // המזכירה פותחת/סוגרת הרשמה למבחן (שדה open_registration)
  app.put('/api/exams/:id/registration', route((req) => {
    const exam = db.prepare('SELECT id FROM exams WHERE id = ?').get(Number(req.params.id));
    if (!exam) throw fail(404, 'מבחן לא נמצא');
    db.prepare('UPDATE exams SET open_registration = ? WHERE id = ?').run(req.body?.open ? 1 : 0, exam.id);
    return { ok: true, open_registration: !!req.body?.open };
  }));

  // ── תשלום חיובים ───────────────────────────────────────────
  app.get('/api/kiosk/fees/:idNumber', route((req) => {
    const student = findStudent(req.params.idNumber);
    return db.prepare(`
      SELECT c.id AS charge_id, f.title, c.amount_agorot,
        COALESCE((SELECT SUM(amount_agorot) FROM fee_payments WHERE charge_id = c.id), 0) AS paid
      FROM fee_charges c JOIN fees f ON f.id = c.fee_id
      WHERE c.student_id = ?
      ORDER BY f.created_at DESC, f.id DESC
    `).all(student.id)
      .map((r) => ({
        charge_id: r.charge_id,
        title: r.title,
        balance: Math.max(0, r.amount_agorot - r.paid) / 100,
      }))
      .filter((r) => r.balance > 0);
  }));

  app.post('/api/kiosk/fees/charges/:chargeId/pay', route(async (req) => {
    if (!paymentService) throw fail(503, 'סליקה אינה פעילה במערכת');
    const student = findStudent(req.body?.id_number);
    const chargeId = Number(req.params.chargeId);
    const charge = db.prepare(`
      SELECT c.id, c.student_id, c.amount_agorot,
        COALESCE((SELECT SUM(amount_agorot) FROM fee_payments WHERE charge_id = c.id), 0) AS paid
      FROM fee_charges c WHERE c.id = ?
    `).get(chargeId);
    // חיוב של תלמידה אחרת לא נחשף ולא מחויב דרך הקיוסק
    if (!charge || charge.student_id !== student.id) throw fail(404, 'החיוב לא נמצא');
    const balance = charge.amount_agorot - charge.paid;
    if (balance <= 0) throw fail(400, 'החיוב כבר שולם');

    return paymentService.chargeFeePayment({
      chargeId,
      amount: balance / 100,
      paymentMethodId: req.body?.payment_method_id,
      userId: req.user?.id,
    });
  }));
}

module.exports = { registerKioskRoutes, initializeKiosk };
