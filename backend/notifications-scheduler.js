/**
 * Scheduled notification checks
 * Runs periodically and sends push notifications for upcoming events
 */
const { sendNotification, sendBulkNotification } = require('./notifications-push');

const PUSH_ENABLED = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);

/**
 * Notify users about tasks due today
 */
async function checkTasksDueToday(db, todayFn) {
  if (!PUSH_ENABLED()) return;
  const today = todayFn();

  // Get all users with tasks due today
  const rows = db.prepare(`
    SELECT t.id, t.user_id, t.title, u.name AS user_name
    FROM personal_tasks t
    JOIN users u ON u.id = t.user_id
    WHERE t.due_date = ?
      AND t.completed_at IS NULL
      AND (t.visibility = 'private' OR t.visibility = 'public')
    GROUP BY t.user_id, t.id
  `).all(today);

  // Group by user
  const byUser = new Map();
  for (const row of rows) {
    if (!byUser.has(row.user_id)) byUser.set(row.user_id, []);
    byUser.get(row.user_id).push(row.title);
  }

  for (const [userId, tasks] of byUser) {
    const count = tasks.length;
    await sendNotification(db, userId, {
      type: 'tasks_due_today',
      title: `יש לך ${count} משימות להיום`,
      body: count === 1
        ? tasks[0]
        : `${tasks.slice(0, 2).join(', ')}${count > 2 ? ` ועוד ${count - 2}...` : ''}`,
      url: '/calendar/personal'
    });
  }
}

/**
 * Notify about equipment due for return today
 */
async function checkEquipmentDueSoon(db) {
  if (!PUSH_ENABLED()) return;
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  // Find overdue loans and loans due tomorrow
  const overdueLoans = db.prepare(`
    SELECT l.*, e.name AS equipment_name
    FROM loans l
    JOIN equipment e ON e.id = l.equipment_id
    WHERE l.actual_return IS NULL
      AND l.expected_return < date('now')
    LIMIT 20
  `).all();

  const dueSoon = db.prepare(`
    SELECT l.*, e.name AS equipment_name
    FROM loans l
    JOIN equipment e ON e.id = l.equipment_id
    WHERE l.actual_return IS NULL
      AND l.expected_return = ?
    LIMIT 20
  `).all(tomorrowStr);

  // Notify all admins/secretaries about overdue
  if (overdueLoans.length) {
    const admins = db.prepare(`
      SELECT id FROM users WHERE role IN ('admin', 'secretary') AND active = 1
    `).all();
    for (const admin of admins) {
      await sendNotification(db, admin.id, {
        type: 'equipment_overdue',
        title: `${overdueLoans.length} פריטי ציוד לא הוחזרו`,
        body: overdueLoans.slice(0, 3).map(l => l.equipment_name).join(', ') +
          (overdueLoans.length > 3 ? ` ועוד ${overdueLoans.length - 3}...` : ''),
        url: '/loans'
      });
    }
  }

  // Notify about due tomorrow
  if (dueSoon.length) {
    const admins = db.prepare(`
      SELECT id FROM users WHERE role IN ('admin', 'secretary') AND active = 1
    `).all();
    for (const admin of admins) {
      await sendNotification(db, admin.id, {
        type: 'equipment_due_soon',
        title: `${dueSoon.length} פריטים אמורים לחזור מחר`,
        body: dueSoon.slice(0, 3).map(l => `${l.equipment_name} (${l.borrower_name})`).join(', '),
        url: '/loans'
      });
    }
  }
}

/**
 * Notify about exams scheduled for tomorrow
 */
async function checkExamsTomorrow(db) {
  if (!PUSH_ENABLED()) return;
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  const exams = db.prepare(`
    SELECT * FROM exams WHERE exam_date = ?
  `).all(tomorrowStr);

  if (!exams.length) return;

  // Notify all active users
  const teachers = db.prepare(`
    SELECT id FROM users WHERE active = 1 AND role IN ('admin', 'secretary', 'laborant')
  `).all();

  const examNames = exams.map(e => e.name).join(', ');

  for (const user of teachers) {
    await sendNotification(db, user.id, {
      type: 'exam_tomorrow',
      title: `מחר יש ${exams.length} מבחן${exams.length > 1 ? 'ות' : ''}`,
      body: examNames,
      url: '/exams'
    });
  }
}

function registerScheduledChecks(db, cronFn, todayFn) {
  if (!PUSH_ENABLED()) {
    console.log('Push notifications disabled (no VAPID keys)');
    return;
  }

  // Every morning at 07:00 Israel time — task reminders and exam alerts
  cronFn('0 7 * * 0-4', async () => {
    try {
      await checkTasksDueToday(db, todayFn);
      await checkExamsTomorrow(db);
    } catch (err) {
      console.error('Morning push notifications error:', err);
    }
  }, { timezone: 'Asia/Jerusalem' });

  // Every day at 09:00 — equipment reminders
  cronFn('0 9 * * 0-4', async () => {
    try {
      await checkEquipmentDueSoon(db);
    } catch (err) {
      console.error('Equipment push notifications error:', err);
    }
  }, { timezone: 'Asia/Jerusalem' });

  console.log('✓ Push notification schedules registered');
}

module.exports = {
  registerScheduledChecks,
  checkTasksDueToday,
  checkEquipmentDueSoon,
  checkExamsTomorrow
};
