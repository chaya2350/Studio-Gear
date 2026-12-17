<div dir="rtl">

# סרטון הדגמה

הסרטון מוקלט מהאתר האמיתי, בגרסת הדמו עם נתוני הדוגמה בלבד. אין בו מסכים מצוירים: כל מה שרואים בו קיים באתר.
מעל האתר מוצגים כיתובים, סמן עכבר והדגשות (`overlay.js`), ובסוף מסך עם כתובת המייל.

## קבצים

| קובץ | מה יש בו |
|---|---|
| `config.js` | כתובת המייל, הכיתובים של מסך הפתיחה ומסך הסיום, גודל המסך ומהירות |
| `record-demo.js` | סדר הפרקים והכיתובים של כל מסך |
| `overlay.js` | הכיתוב התחתון, הסמן, ההדגשות והכרטיסים |
| `out/demo.webm` | הסרטון המוכן (לא נשמר ב-git) |

## הקלטה מחדש

1. מפעילים את שרת הדמו מהריפו `SeminarBeclickDemo`, על **תיקיית נתונים חדשה וריקה**, כדי שנתוני הדוגמה ייטענו נקיים ויחסית לתאריך של היום:

   ```bash
   cd SeminarBeclickDemo/backend
   PORT=3100 STUDIO_DATA_DIR=../../video-demo-data node index.js
   ```

2. מקליטים (מתיקיית Studio-Gear, שבה מותקן Playwright):

   ```bash
   node docs/demo/video/record-demo.js
   ```

   **הגרסה הקצרה** (כ-3 דקות, ארבעה תהליכים שלמים: אישורים, נוכחות, מבחנים וחדרים):
   `DEMO_VERSION=short node docs/demo/video/record-demo.js` (פלט: `out/demo-short.webm`).

   אפשר להקליט רק פרקים מסוימים לבדיקה: `node docs/demo/video/record-demo.js approvals exams`.
   `DEMO_PACE=1.2` מאט את כל הסרטון ב-20%.

3. ממירים ל-MP4 ומאיצים פי 1.4 (צריך ffmpeg מלא; ה-ffmpeg של Playwright לא יודע ליצור MP4):

   ```bash
   ffmpeg -i docs/demo/video/out/demo.webm -vf "setpts=PTS/1.4" -r 30 -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p -movflags +faststart -an "artifacts/סרטון-הדגמה-סמינר-בקליק.mp4"
   ```

   הסרטון המוכן נשמר ב-`artifacts/` (התיקייה מוחרגת ב-`.gitignore`, ולכן מוסיפים אותו עם `git add -f`).

</div>
