const { randomBytes, scryptSync, timingSafeEqual } = require('crypto');

const SESSION_SECONDS = 7 * 24 * 60 * 60;

function sessionCookie(value, remember, secure, clear = false) {
  const maxAge = clear ? '; Max-Age=0' : remember ? `; Max-Age=${SESSION_SECONDS}` : '';
  return `studio_session=${value}; HttpOnly; SameSite=Strict; Path=/${maxAge}${secure ? '; Secure' : ''}`;
}

function initializeAuthSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS mfa_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS mfa_codes_user_id_idx ON mfa_codes(user_id);
  `);

  const usersSchema = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'").get()?.sql || '';
  if (/CHECK\s*\(\s*role\s+IN\s*\(/i.test(usersSchema)) {
    db.pragma('foreign_keys = OFF');
    try {
      db.transaction(() => {
        db.exec(`
          CREATE TABLE users_role_migration_new (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL UNIQUE COLLATE NOCASE,
            password_salt TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL,
            active INTEGER NOT NULL DEFAULT 1,
            created_at TEXT NOT NULL
          );
          INSERT INTO users_role_migration_new
            (id, name, email, password_salt, password_hash, role, active, created_at)
          SELECT id, name, email, password_salt, password_hash, role, active, created_at FROM users;
          DROP TABLE users;
          ALTER TABLE users_role_migration_new RENAME TO users;
        `);
      })();
    } finally {
      db.pragma('foreign_keys = ON');
    }
  }
}

function hashPassword(password, salt = randomBytes(16).toString('hex')) {
  const hash = scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function generateMFACode() {
  return Math.random().toString().slice(2, 8).padStart(6, '0');
}

function createMFACode(db, userId, expiresIn = 10 * 60 * 1000) {
  const code = generateMFACode();
  const expiresAt = new Date(Date.now() + expiresIn).toISOString();
  db.prepare('INSERT INTO mfa_codes (user_id, code, expires_at, created_at) VALUES (?, ?, ?, ?)')
    .run(userId, code, expiresAt, new Date().toISOString());
  return code;
}

function verifyMFACode(db, userId, code) {
  const record = db.prepare(
    'SELECT id FROM mfa_codes WHERE user_id = ? AND code = ? AND expires_at > ? AND used_at IS NULL'
  ).get(userId, code, new Date().toISOString());

  if (!record) return false;

  db.prepare('UPDATE mfa_codes SET used_at = ? WHERE id = ?')
    .run(new Date().toISOString(), record.id);

  return true;
}

module.exports = { hashPassword, initializeAuthSchema, verifyPassword, sessionCookie, SESSION_SECONDS, generateMFACode, createMFACode, verifyMFACode };
