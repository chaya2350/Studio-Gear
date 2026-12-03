/**
 * Push Notifications Module
 * Handles Web Push API subscriptions and notification sending
 */

const webpush = require('web-push');

function initializePushNotifications(db) {
  // Create subscriptions table
  db.exec(`
    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL,
      p256dh_key TEXT NOT NULL,
      auth_key TEXT NOT NULL,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_used_at TEXT,
      UNIQUE(user_id, endpoint)
    );
    CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);
  `);

  // User notification preferences
  db.exec(`
    CREATE TABLE IF NOT EXISTS notification_preferences (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      enabled INTEGER NOT NULL DEFAULT 1,
      tasks_due_today INTEGER NOT NULL DEFAULT 1,
      tasks_due_soon INTEGER NOT NULL DEFAULT 1,
      equipment_overdue INTEGER NOT NULL DEFAULT 1,
      equipment_due_soon INTEGER NOT NULL DEFAULT 1,
      new_messages INTEGER NOT NULL DEFAULT 1,
      page_access_requests INTEGER NOT NULL DEFAULT 1,
      exam_tomorrow INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Notification log
  db.exec(`
    CREATE TABLE IF NOT EXISTS notification_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      notification_type TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      data TEXT,
      sent_at TEXT NOT NULL DEFAULT (datetime('now')),
      read_at TEXT
    );
    CREATE INDEX IF NOT EXISTS notification_log_user_idx ON notification_log(user_id, sent_at DESC);
  `);

  // Set VAPID keys from environment or generate warning
  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
  const vapidEmail = process.env.VAPID_EMAIL || 'mailto:admin@studiogear.local';

  if (vapidPublicKey && vapidPrivateKey) {
    webpush.setVapidDetails(vapidEmail, vapidPublicKey, vapidPrivateKey);
    console.log('✓ Push notifications configured');
  } else {
    console.warn('⚠ VAPID keys not set. Generate with: npx web-push generate-vapid-keys');
    console.warn('  Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY environment variables');
  }
}

function getPreferences(db, userId) {
  let prefs = db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(userId);
  if (!prefs) {
    // Create default preferences
    db.prepare(`
      INSERT INTO notification_preferences (user_id) VALUES (?)
    `).run(userId);
    prefs = db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(userId);
  }
  return prefs;
}

function saveSubscription(db, userId, subscription, userAgent = null) {
  const { endpoint, keys } = subscription;
  if (!endpoint || !keys?.p256dh || !keys?.auth) {
    throw new Error('פרטי מנוי לא תקינים');
  }

  db.prepare(`
    INSERT INTO push_subscriptions (user_id, endpoint, p256dh_key, auth_key, user_agent)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, endpoint) DO UPDATE SET
      p256dh_key = excluded.p256dh_key,
      auth_key = excluded.auth_key,
      user_agent = excluded.user_agent,
      last_used_at = datetime('now')
  `).run(userId, endpoint, keys.p256dh, keys.auth, userAgent);
}

function removeSubscription(db, userId, endpoint) {
  db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, endpoint);
}

function getUserSubscriptions(db, userId) {
  return db.prepare(`
    SELECT endpoint, p256dh_key, auth_key
    FROM push_subscriptions
    WHERE user_id = ?
  `).all(userId);
}

async function sendNotification(db, userId, { type, title, body, data = {}, url = null }) {
  const prefs = getPreferences(db, userId);
  
  // Check if user has notifications enabled globally
  if (!prefs.enabled) return { sent: 0, reason: 'disabled' };
  
  // Check type-specific preference
  const typeKey = type.replace(/-/g, '_');
  if (prefs[typeKey] === 0) return { sent: 0, reason: 'type_disabled' };

  const subscriptions = getUserSubscriptions(db, userId);
  if (!subscriptions.length) return { sent: 0, reason: 'no_subscriptions' };

  const payload = JSON.stringify({
    title,
    body,
    icon: '/assets/icons/icon-192x192.png',
    badge: '/assets/icons/badge-96x96.png',
    data: { ...data, url: url || '/' },
    timestamp: Date.now()
  });

  const results = await Promise.allSettled(
    subscriptions.map(sub => {
      const pushSubscription = {
        endpoint: sub.endpoint,
        keys: {
          p256dh: sub.p256dh_key,
          auth: sub.auth_key
        }
      };
      return webpush.sendNotification(pushSubscription, payload);
    })
  );

  // Count successes and remove failed subscriptions
  let sent = 0;
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      sent++;
      db.prepare('UPDATE push_subscriptions SET last_used_at = datetime(?) WHERE endpoint = ?')
        .run(new Date().toISOString(), subscriptions[index].endpoint);
    } else {
      // Remove subscription if it's expired or invalid
      const statusCode = result.reason?.statusCode;
      if (statusCode === 404 || statusCode === 410) {
        db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(subscriptions[index].endpoint);
      }
    }
  });

  // Log notification
  db.prepare(`
    INSERT INTO notification_log (user_id, notification_type, title, body, data)
    VALUES (?, ?, ?, ?, ?)
  `).run(userId, type, title, body, JSON.stringify(data));

  return { sent, total: subscriptions.length };
}

async function sendBulkNotification(db, userIds, notification) {
  const results = await Promise.allSettled(
    userIds.map(userId => sendNotification(db, userId, notification))
  );
  return results.map((r, i) => ({ userId: userIds[i], ...r.value }));
}

function getNotificationLog(db, userId, limit = 50) {
  return db.prepare(`
    SELECT * FROM notification_log
    WHERE user_id = ?
    ORDER BY sent_at DESC
    LIMIT ?
  `).all(userId, limit);
}

function markNotificationAsRead(db, notificationId, userId) {
  db.prepare(`
    UPDATE notification_log
    SET read_at = datetime('now')
    WHERE id = ? AND user_id = ? AND read_at IS NULL
  `).run(notificationId, userId);
}

function getUnreadCount(db, userId) {
  return db.prepare(`
    SELECT COUNT(*) as count
    FROM notification_log
    WHERE user_id = ? AND read_at IS NULL
  `).get(userId).count;
}

module.exports = {
  initializePushNotifications,
  saveSubscription,
  removeSubscription,
  getUserSubscriptions,
  sendNotification,
  sendBulkNotification,
  getPreferences,
  getNotificationLog,
  markNotificationAsRead,
  getUnreadCount
};
