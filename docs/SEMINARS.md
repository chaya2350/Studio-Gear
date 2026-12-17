<div dir="rtl">

# סמינרים ומצב דמו

אותו קוד משרת כל סמינר וגם את גרסת הדמו. כל מה שייחודי לסמינר אחד נמצא בתיקייה משלו תחת `seminars/`.

## תיקיית סמינר

```
seminars/<שם>/
  seminar.json        שם הסמינר, שם קצר, שם מלא, סמל מוסד, חתימת המנהלת וקבצי הדוגמה שמוצגים בדף הנחיתה
  rooms.js            מפת החדרים ההתחלתית
  public/             קבצים שהשרת מגיש בכתובת הראשית של האתר
    logo.png
    blank-background.png    נייר המכתבים לאישורים
    landing/*.png           צילומי מסך לדף הנחיתה
    samples/<סוג>-sample.pdf
```

בחירת התיקייה:

| משתנה | מה עושה |
|---|---|
| `SEMINAR` | שם התיקייה תחת `seminars/`. ברירת המחדל: `gur` |
| `SEMINAR_DIR` | נתיב מלא לתיקיית סמינר שנמצאת במקום אחר (גובר על `SEMINAR`) |

הממשק מקבל את השם מ-`GET /api/branding`. אין לכתוב שם של סמינר בקוד המשותף: הבדיקה `backend/test/branding.test.js` נכשלת אם זה קורה.

### סמינר חדש

1. מעתיקים את `seminars/demo` לתיקייה חדשה, למשל `seminars/beit-yaakov-x`.
2. מעדכנים את `seminar.json`, ומחליפים את הלוגו, נייר המכתבים ומפת החדרים.
3. מפעילים עם `SEMINAR=beit-yaakov-x`.

## מצב דמו

`DEMO_MODE=1` (יחד עם `SEMINAR=demo`) מפעיל את גרסת ההדגמה ללקוחות:

- **נתוני דוגמה בדויים** נטענים במסד ריק (`backend/demo-seed.js`). הטעינה מסרבת לפעול על מסד שכבר יש בו תלמידות או משתמשות אמיתיות.
- **עותק לכל דפדפן:** כל מבקר עובד על עותק זמני משלו בזיכרון השרת (`backend/demo-sandbox.js`), והשינויים שלו נשמרים בדפדפן שלו לשבוע (`demo-journal.interceptor.ts`).
- **משתמשי דמו לשבוע:** בעלת המערכת (`owner@demo.example`) יוצרת אותם במסך **משתמשי דמו**. כשהשבוע נגמר מוצג מסך "זמן ההתנסות הסתיים" (`backend/demo-accounts.js`).
- **מסך הכניסה** ממולא מראש בפרטי משתמשת הדמו.
- **דף תשלום להדגמה** שנראה כמו שער תשלום, בלי שדות פתוחים לכרטיס אמיתי.

בלי `DEMO_MODE` שום דבר מזה לא נטען.

| משתנה | ברירת מחדל | מה עושה |
|---|---|---|
| `DEMO_EMAIL` / `DEMO_PASSWORD` | `demo@demo.example` / `DemoDemo2026` | פרטי הכניסה של משתמשת הדמו |
| `DEMO_OWNER_EMAIL` / `DEMO_OWNER_PASSWORD` | `owner@demo.example` / סיסמה אקראית | בעלת המערכת. הסיסמה האקראית נשמרת ב-`demo-owner-password.txt` בתיקיית הנתונים |
| `DEMO_CONTACT_EMAIL` | `mcpsmartcode@gmail.com` | כתובת ליצירת קשר במסך סיום ההתנסות |
| `DEMO_NIGHTLY_RESET` | `false` | `true` מחזיר את הנתונים למצב ההתחלתי בכל לילה ב-03:30 |
| `DEMO_SEED` | `true` | `false` מבטל את טעינת נתוני הדוגמה |
| `DEMO_SANDBOX` | `true` | `false` מבטל את העותק הנפרד לכל דפדפן |

⚠️ לעולם לא להפעיל מצב דמו על תיקיית הנתונים של מערכת אמיתית.

### הרצה

```bash
# פיתוח
cd backend && SEMINAR=demo DEMO_MODE=1 STUDIO_DATA_DIR=./demo-data node index.js

# Docker: לתמונה נכנסת רק התיקייה seminars/demo, בלי קבצים של סמינר אחר
docker build --build-arg SEMINAR=demo -t seminary-demo .
docker run -d -p 3000:3000 -e DEMO_MODE=1 -v seminary-demo-data:/data seminary-demo
```

</div>
