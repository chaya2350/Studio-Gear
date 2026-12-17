// מחזיר את נתוני הדמו למצב ההתחלתי (משתמשים ומשתמשי דמו נשמרים).
// יש לעצור את השרת לפני ההרצה: node scripts/reset-demo.js
const path = require('path');
const Database = require('better-sqlite3');
const { resetDemoData } = require('../demo-seed');

const base = path.join(__dirname, '..');
const dataDir = process.env.STUDIO_DATA_DIR || base;
const db = new Database(path.join(dataDir, 'studio.db'));
resetDemoData(db, {
  uploadsDir: path.join(dataDir, 'uploads'),
  requirementFilesDir: path.join(dataDir, 'requirement-files'),
});
db.close();
console.log('נתוני הדמו אופסו ונטענו מחדש.');
