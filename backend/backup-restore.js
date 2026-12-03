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

  // Restore the database
  // We need to close and re-open, but since we can't do that easily with better-sqlite3,
  // we restore tables one by one using SQLite's ATTACH/restore mechanism
  const sqlitePath = path.join(backupPath, 'studio.db');
  
  // Use SQLite VACUUM INTO to get a copy, then swap
  // For now we'll copy the file bytes approach via attaching
  db.exec(`PRAGMA wal_checkpoint(TRUNCATE)`);
  
  // Load backup db
  const restoreDb = require('better-sqlite3')(sqlitePath, { readonly: true });
  
  // Get list of tables from backup
  const tables = restoreDb.prepare(`
    SELECT name, sql FROM sqlite_master
    WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
    ORDER BY name
  `).all();

  db.exec('BEGIN');
  try {
    // Attach backup db
    db.exec(`ATTACH DATABASE '${sqlitePath.replace(/'/g, "''")}' AS backup_db`);

    for (const table of tables) {
      try {
        // Recreate table if it doesn't exist
        db.exec(table.sql.replace('CREATE TABLE', 'CREATE TABLE IF NOT EXISTS'));
        // Clear and repopulate
        db.exec(`DELETE FROM "${table.name}"`);
        db.exec(`INSERT INTO "${table.name}" SELECT * FROM backup_db."${table.name}"`);
      } catch (err) {
        console.warn(`Skipping table ${table.name}:`, err.message);
      }
    }

    db.exec('DETACH DATABASE backup_db');
    db.exec('COMMIT');
    restoreDb.close();
    return { success: true, restored_tables: tables.length };
  } catch (err) {
    db.exec('ROLLBACK');
    try { db.exec('DETACH DATABASE backup_db'); } catch {}
    restoreDb.close();
    throw err;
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
      res.json({ ...result, message: `הגיבוי מתאריך ${name} שוחזר בהצלחה` });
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

module.exports = { registerBackupRoutes, getBackupList };
