/**
 * Backup Restore & Management Module
 * Provides endpoints for listing, downloading and restoring backups
 */
const fs = require('fs');
const path = require('path');

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function getBackupList(dataDir) {
  const backupsDir = path.join(dataDir, 'backups');
  
  try {
    await fs.promises.access(backupsDir);
  } catch {
    return [];
  }

  const entries = await fs.promises.readdir(backupsDir, { withFileTypes: true });
  const backupDirs = entries
    .filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(e.name))
    .map(e => e.name)
    .sort()
    .reverse();

  const backups = [];
  for (const name of backupDirs) {
    const backupPath = path.join(backupsDir, name);
    const dbPath = path.join(backupPath, 'studio.db');
    
    let dbSize = 0;
    let totalSize = 0;
    let fileCount = 0;
    let dbDate = null;

    try {
      const dbStat = await fs.promises.stat(dbPath);
      dbSize = dbStat.size;
      dbDate = dbStat.mtime.toISOString();
    } catch {}

    // Count uploads
    const uploadsPath = path.join(backupPath, 'uploads');
    try {
      const uploadFiles = await fs.promises.readdir(uploadsPath);
      fileCount = uploadFiles.length;
      for (const f of uploadFiles) {
        try {
          const fStat = await fs.promises.stat(path.join(uploadsPath, f));
          totalSize += fStat.size;
        } catch {}
      }
    } catch {}

    totalSize += dbSize;

    backups.push({
      name,
      date: name,
      db_size: dbSize,
      db_size_formatted: formatSize(dbSize),
      total_size: totalSize,
      total_size_formatted: formatSize(totalSize),
      file_count: fileCount,
      created_at: dbDate,
      has_db: dbSize > 0
    });
  }

  return backups;
}

async function restoreBackup({ db, dataDir, backupName }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(backupName)) {
    throw new Error('שם גיבוי לא תקין');
  }

  const backupsDir = path.join(dataDir, 'backups');
  const backupPath = path.join(backupsDir, backupName);
  const dbBackupPath = path.join(backupPath, 'studio.db');

  // Verify backup exists
  try {
    await fs.promises.access(dbBackupPath);
  } catch {
    throw new Error('קובץ הגיבוי לא נמצא');
  }

  // Create a "before-restore" backup first
  const beforeRestoreDir = path.join(backupsDir, '.before-restore');
  await fs.promises.rm(beforeRestoreDir, { recursive: true, force: true });
  await fs.promises.mkdir(beforeRestoreDir, { recursive: true });
  await db.backup(path.join(beforeRestoreDir, 'studio.db'));

  const sqlitePath = path.join(backupPath, 'studio.db');
  return restoreDatabaseFrom(db, sqlitePath);
}

const quoteIdent = name => `"${String(name).replace(/"/g, '""')}"`;
const LEGACY_PERMISSION_ACTIONS = `
  SELECT role_key, permission_key, 'create' AS action, enabled FROM backup_db.role_permissions WHERE action = 'change'
  UNION ALL SELECT role_key, permission_key, 'edit', enabled FROM backup_db.role_permissions WHERE action = 'change'
  UNION ALL SELECT role_key, permission_key, 'delete', enabled FROM backup_db.role_permissions WHERE action = 'change'
  UNION ALL SELECT role_key, permission_key, 'edit', enabled FROM backup_db.role_permissions WHERE action = 'update'
  UNION ALL SELECT role_key, permission_key, action, enabled FROM backup_db.role_permissions
    WHERE action IN ('view', 'create', 'edit', 'delete')`;

/**
 * משחזר את כל הטבלאות מקובץ גיבוי — הכול או כלום.
 *
 * - כל השחזור רץ בטרנזקציה אחת: אם טבלה אחת נכשלת, שום דבר לא משתנה.
 * - גיבוי מגרסה ישנה: מעתיקים לפי שמות העמודות המשותפות; עמודה חדשה מקבלת ברירת מחדל.
 * - הרשאות בפורמט הישן ('change'/'update') מומרות לפורמט הנוכחי, כמו בעליית השרת.
 * - מפתחות זרים כבויים בזמן ההעתקה (סדר המחיקה לא משנה) ונבדקים בסוף.
 * - ATTACH/DETACH נעשים מחוץ לטרנזקציה (SQLite לא מאפשר DETACH בתוכה).
 */
function restoreDatabaseFrom(db, sqlitePath) {
  const backupDb = require('better-sqlite3')(sqlitePath, { readonly: true, fileMustExist: true });
  let tables;
  try {
    tables = backupDb.prepare(`
      SELECT name, sql FROM sqlite_master
      WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
      ORDER BY name
    `).all();
  } finally {
    backupDb.close();
  }
  if (!tables.length) throw new Error('קובץ הגיבוי ריק — אין בו טבלאות');

  const foreignKeysWereOn = db.pragma('foreign_keys', { simple: true }) === 1;
  db.exec(`ATTACH DATABASE '${sqlitePath.replace(/'/g, "''")}' AS backup_db`);
  try {
    db.pragma('foreign_keys = OFF');
    const columnsOf = (schema, table) =>
      db.prepare(`PRAGMA ${schema}.table_info(${quoteIdent(table)})`).all().map(c => c.name);
    const countOf = (schema, table) =>
      db.prepare(`SELECT COUNT(*) AS n FROM ${schema}.${quoteIdent(table)}`).get().n;

    const details = db.transaction(() => {
      const result = [];
      for (const table of tables) {
        const name = table.name;
        const q = quoteIdent(name);
        try {
          db.exec(table.sql.replace(/^CREATE TABLE\s+(?:IF NOT EXISTS\s+)?/i, 'CREATE TABLE IF NOT EXISTS main.'));
          const currentColumns = columnsOf('main', name);
          const backupColumns = columnsOf('backup_db', name);
          const common = backupColumns.filter(c => currentColumns.includes(c));
          if (!common.length) throw new Error('אין עמודות משותפות בין הגיבוי למערכת');
          const expected = countOf('backup_db', name);

          db.exec(`DELETE FROM main.${q}`);
          if (name === 'role_permissions') {
            db.exec(`INSERT OR IGNORE INTO main.role_permissions (role_key, permission_key, action, enabled) ${LEGACY_PERMISSION_ACTIONS}`);
          } else {
            const cols = common.map(quoteIdent).join(', ');
            db.exec(`INSERT INTO main.${q} (${cols}) SELECT ${cols} FROM backup_db.${q}`);
            const restored = countOf('main', name);
            if (restored !== expected) throw new Error(`שוחזרו ${restored} שורות מתוך ${expected}`);
          }
          result.push({
            table: name,
            rows: countOf('main', name),
            new_columns_with_defaults: currentColumns.filter(c => !backupColumns.includes(c))
          });
        } catch (error) {
          throw new Error(`שחזור הטבלה "${name}" נכשל: ${error.message}. שום נתון לא שונה.`);
        }
      }

      const restoredNames = new Set(tables.map(t => t.name));
      const violations = db.pragma('foreign_key_check');
      const broken = violations.filter(v => restoredNames.has(v.table));
      if (broken.length) {
        const sample = broken.slice(0, 3).map(v => `${v.table}→${v.parent}`).join(', ');
        throw new Error(`הגיבוי מכיל ${broken.length} קישורים שבורים בין טבלאות (${sample}). שום נתון לא שונה.`);
      }

      // טבלאות שלא היו בגיבוי (נוספו אחריו) שומרות את הנתונים הנוכחיים. שורות בהן שמצביעות על
      // רשומה שלא קיימת בגיבוי נמחקות — אחרת רשומה חדשה עם אותו מזהה "תירש" אותן
      // (למשל תקלת תחזוקה שתחסום פריט ציוד חדש).
      const removedOrphans = {};
      const seen = new Set();
      for (const v of violations) {
        if (v.rowid == null) throw new Error(`לא ניתן לנקות קישורים שבורים בטבלה "${v.table}". שום נתון לא שונה.`);
        const key = `${v.table}\u0000${v.rowid}`;
        if (seen.has(key)) continue; // שורה עם כמה קישורים שבורים מופיעה כמה פעמים
        seen.add(key);
        db.prepare(`DELETE FROM main.${quoteIdent(v.table)} WHERE rowid = ?`).run(v.rowid);
        removedOrphans[v.table] = (removedOrphans[v.table] || 0) + 1;
      }
      return { result, removedOrphans };
    })();

    return {
      success: true,
      restored_tables: details.result.length,
      details: details.result,
      removed_orphans: details.removedOrphans
    };
  } finally {
    db.exec('DETACH DATABASE backup_db');
    if (foreignKeysWereOn) db.pragma('foreign_keys = ON');
  }
}

function registerBackupRoutes(app, db, { dataDir, requireAdmin, createBackupFn }) {
  // GET /api/backups — list all backups
  app.get('/api/backups', requireAdmin, async (req, res) => {
    try {
      const backups = await getBackupList(dataDir);
      res.json(backups);
    } catch (error) {
      res.status(500).json({ error: 'שגיאה בטעינת רשימת הגיבויים' });
    }
  });

  // POST /api/backups/create — create an on-demand backup
  app.post('/api/backups/create', requireAdmin, async (req, res) => {
    try {
      const result = await createBackupFn();
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: `שגיאה ביצירת גיבוי: ${error.message}` });
    }
  });

  // GET /api/backups/:name/status — get info about a specific backup
  app.get('/api/backups/:name/status', requireAdmin, async (req, res) => {
    const { name } = req.params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) return res.status(400).json({ error: 'שם גיבוי לא תקין' });
    
    const backupsDir = path.join(dataDir, 'backups');
    const backupPath = path.join(backupsDir, name);
    
    try {
      const dbStat = await fs.promises.stat(path.join(backupPath, 'studio.db'));
      let fileCount = 0;
      try {
        const files = await fs.promises.readdir(path.join(backupPath, 'uploads'));
        fileCount = files.length;
      } catch {}

      res.json({
        name,
        date: name,
        db_size: dbStat.size,
        db_size_formatted: formatSize(dbStat.size),
        file_count: fileCount,
        created_at: dbStat.mtime.toISOString()
      });
    } catch {
      res.status(404).json({ error: 'הגיבוי לא נמצא' });
    }
  });

  // POST /api/backups/:name/restore — restore from backup
  app.post('/api/backups/:name/restore', requireAdmin, async (req, res) => {
    const { name } = req.params;
    const { confirm } = req.body;

    if (confirm !== 'restore') {
      return res.status(400).json({
        error: 'יש לשלוח confirm: "restore" כדי לאשר את שחזור הגיבוי',
        warning: 'פעולה זו תדרוס את כל הנתונים הנוכחיים. הפעולה אינה הפיכה אלא אם יש גיבוי נוסף.'
      });
    }

    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'רק מנהלת מערכת יכולה לשחזר גיבוי' });
    }

    try {
      const result = await restoreBackup({ db, dataDir, backupName: name });
      res.json({
        ...result,
        message: `הגיבוי מתאריך ${name} שוחזר בהצלחה. מומלץ להפעיל מחדש את השרת כדי שעדכוני המבנה יחולו על הנתונים המשוחזרים.`
      });
    } catch (error) {
      console.error('Restore backup failed:', error);
      res.status(500).json({ error: `שגיאה בשחזור: ${error.message}` });
    }
  });

  // DELETE /api/backups/:name — delete a backup
  app.delete('/api/backups/:name', requireAdmin, async (req, res) => {
    const { name } = req.params;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(name)) return res.status(400).json({ error: 'שם גיבוי לא תקין' });
    
    const backupPath = path.join(dataDir, 'backups', name);
    try {
      await fs.promises.rm(backupPath, { recursive: true, force: true });
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: `שגיאה במחיקת גיבוי: ${error.message}` });
    }
  });
}

module.exports = { registerBackupRoutes, getBackupList, restoreBackup, restoreDatabaseFrom };
