// מקליט סרטון הדגמה של האתר האמיתי, עם נתוני הדמו בלבד.
// לפני ההרצה: שרת הדמו (ריפו SeminarBeclickDemo) רץ בכתובת שב-config.js, על תיקיית נתונים חדשה.
// הרצה: node docs/demo/video/record-demo.js        (פלט: docs/demo/video/out/demo.webm)
// אפשר להריץ רק חלק מהפרקים: node record-demo.js students attendance
const path = require('path');
const fs = require('fs');
const cfg = require('./config');
const { chromium } = require(process.env.PW || 'playwright');

const OUT_DIR = path.join(__dirname, 'out');
// הלוגו החדש של סמינר בקליק (גרסה לרקע כהה)
const LOGO = 'data:image/svg+xml;base64,' + fs.readFileSync(path.join(__dirname, 'assets', 'logo-dark.svg')).toString('base64');
const MCP_LOGO = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, 'assets', 'mcp-logo.png')).toString('base64');
const logo = cls => `<img class="logo ${cls}" src="${LOGO}" alt="סמינר בקליק">`;
const RAW_DIR = path.join(OUT_DIR, 'raw');
const W = cfg.width, H = cfg.height;
const only = process.argv.slice(2);

let page, chapterName = '';
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const wait = ms => page.waitForTimeout(Math.round(ms * cfg.pace));

// ---------- כלי הדמיה ----------
let snapNo = 0;
// step: מספר השלב בתוך הקטע (מוצג בעיגול ליד הכיתוב). בלי step — כיתוב בלי מספר
async function say(text, ms = 3200, step) {
  await page.evaluate(([c, t, n]) => window.__dv.caption(c, t, n), [chapterName, text, step ?? null]);
  if (process.env.DEMO_SNAP) {
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(OUT_DIR, 'snaps', String(++snapNo).padStart(3, '0') + '.jpg'), type: 'jpeg', quality: 55 });
  }
  await wait(ms);
}
async function card(html, ms) {
  await page.evaluate(h => window.__dv.card(h), html);
  await wait(ms);
}
async function hideCard() { await page.evaluate(() => window.__dv.hideCard()); await wait(550); }

async function chapter(title, subtitle, ms = 2300) {
  chapterName = title;
  await page.evaluate(() => window.__dv.hideCaption());
  const e = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  await card(`<div class="eyebrow">${e(subtitle || '')}</div><h1>${e(title)}</h1>`, ms);
  await hideCard();
}

async function box(loc) {
  await loc.scrollIntoViewIfNeeded({ timeout: 4000 }).catch(() => {});
  return loc.boundingBox({ timeout: 3000 }).catch(() => null);
}
async function point(loc, ms = 1300) {
  const b = await box(loc);
  if (!b) return null;
  const x = b.x + Math.min(b.width / 2, 160), y = b.y + b.height / 2;
  await page.evaluate(([x, y, r]) => { window.__dv.cursor(x, y); window.__dv.ring(r); }, [x, y, b]);
  await page.mouse.move(x, y, { steps: 8 });
  await wait(ms);
  return { x, y };
}
async function unring() { await page.evaluate(() => window.__dv.ring(null)); }
async function click(loc, after = 900) {
  const p = await point(loc, 850);
  if (!p) throw new Error('element not visible');
  await page.evaluate(([x, y]) => window.__dv.press(x, y, true), [p.x, p.y]);
  await wait(160);
  await loc.click({ timeout: 5000 });
  await page.evaluate(([x, y]) => window.__dv.press(x, y, false), [p.x, p.y]);
  await unring();
  await wait(after);
}
async function typeSlow(loc, text, delay = 110) {
  await click(loc, 200);
  await loc.pressSequentially(text, { delay: Math.round(delay * cfg.pace) });
}
// גלילה רכה של הדף (או של אזור התוכן אם הוא זה שנגלל)
async function scroll(dy, ms = 1400) {
  await page.evaluate(dy => {
    const cands = [document.scrollingElement, ...document.querySelectorAll('main, .content, .main-content, mat-sidenav-content')];
    const el = cands.find(e => e && e.scrollHeight > e.clientHeight + 20 && getComputedStyle(e).overflowY !== 'hidden') || document.scrollingElement;
    el.scrollBy({ top: dy, behavior: 'smooth' });
  }, dy);
  await wait(ms);
}
async function toTop() {
  await page.evaluate(() => {
    document.scrollingElement.scrollTo({ top: 0, behavior: 'smooth' });
    document.querySelectorAll('main, .content, .main-content').forEach(e => e.scrollTo({ top: 0, behavior: 'smooth' }));
  });
  await wait(700);
}
// ניווט דרך התפריט הצדדי, כמו משתמשת אמיתית
async function nav(href, settle = 1800) {
  const link = page.locator(`aside a[href="${href}"]`).first();
  if (await link.count()) await click(link, 300);
  else await page.goto(cfg.baseUrl + href);
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(settle);
}
const byText = (sel, text) => page.locator(sel, { hasText: text }).first();

// פרק שנכשל לא עוצר את כל ההקלטה: נרשם ביומן וממשיכים
const failures = [];
async function step(name, fn) {
  try { await fn(); }
  catch (e) { failures.push(`${name}: ${e.message.split('\n')[0]}`); log('  ! נכשל:', name, '-', e.message.split('\n')[0]); }
}

// ---------- הפרקים ----------
const CHAPTERS = {};

CHAPTERS.intro = async () => {
  const i = cfg.intro;
  const e = page.evaluate.bind(page);
  await e(() => window.__dv.hideCaption());
  await card(`${logo('big')}<div class="sub">${i.subtitle}</div>
    <div class="chips"><span>${i.note}</span></div>`, 5200);
  await hideCard();
  chapterName = 'כניסה למערכת';
  await say('כל משתמשת נכנסת עם חשבון משלה, ורואה רק את מה שהתפקיד שלה מתיר', 3600);
  await click(page.locator('button[type=submit]'), 300);
  await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(1200);
};

CHAPTERS.home = async () => {
  await chapter('דף הבית', 'הכול במבט אחד');
  await say('דף הבית מברך לפי השעה, עם תאריך לועזי ועברי ומונים חיים', 3600);
  await step('ברכת יום הולדת', async () => {
    const bd = page.locator('main').getByText('יום הולדת').first();
    if (await bd.count()) await point(bd, 900);
    await say('ברכה אוטומטית לתלמידה שחוגגת היום יום הולדת', 3000);
  });
  await step('משימות ואירועים', async () => {
    await scroll(420);
    await point(byText('main h2, main h3', 'משימות'), 600);
    await say('המשימות שלי להיום והאירועים הקרובים מלוח השנה', 3400);
    await scroll(450);
    await point(byText('main h2, main h3', 'תמונת מצב כיתתית'), 600);
    await say('תמונת מצב כיתתית, ומי מחוברת עכשיו למערכת', 3200);
    await unring();
    await toTop();
  });
  await step('התאמת לוח הבית', async () => {
    await point(byText('button', 'התאמת לוח הבית'), 600);
    await say('כל משתמשת בוחרת אילו כרטיסים יופיעו לה בדף הבית', 3000);
    await unring();
  });
  await step('חיפוש גלובלי', async () => {
    const search = page.locator('header input, [placeholder*="Ctrl+B"]').first();
    await typeSlow(search, 'גרוס', 160);
    await wait(1600);
    await say('חיפוש מהיר מכל מסך (Ctrl+B): תלמידות, מורות, ציוד ועוד', 3600);
    await search.fill('');
    await page.keyboard.press('Escape');
    await unring();
  });
  await step('התראות וצבעים', async () => {
    await point(page.locator('button[aria-label*="התראות"], button[title*="התראות"]').first(), 700);
    await say('מרכז התראות, מצב כהה ובחירת צבע לאתר', 3000);
    await unring();
  });
};

CHAPTERS.students = async () => {
  await chapter('תלמידות', 'כרטיס תלמידה מלא');
  await nav('/students');
  await say('מחפשות תלמידה לפי שם או תעודת זהות', 2400);
  await step('חיפוש תלמידה', async () => {
    const input = page.locator('main input').first();
    await typeSlow(input, 'גרוס', 160);
    await wait(1400);
    await click(page.locator('.suggestion-item', { hasText: 'גרוס לאה' }).first(), 1200);
    await say('תצוגה מקדימה של התלמידה, ומשם לכרטיס המלא', 2600);
    await click(page.locator('a.view-full-btn'), 1800);
  });
  await page.waitForLoadState('networkidle').catch(() => {});
  await say('כרטיס התלמידה: פרטים, מסלול, דרישות, ממוצע מבחנים והשאלות', 4000);
  await step('דרישות', async () => {
    await point(page.locator('main').getByText('דרישות מסלול').first(), 900);
    await say('דרישות המסלול מסומנות, וחובות חסרות מודגשות באזהרה', 3400);
  });
  await step('פרטים אישיים', async () => {
    await scroll(520);
    await say('תאריכים עבריים ולועזיים, סטטוס אישי, ותאריך החתונה עם מקום האירוע', 4000);
    await scroll(520);
    await say('לוח מודעות אישי לתלמידה, ציוני המבחנים וחופשות מאושרות', 3800);
    await scroll(600);
    await wait(1200);
    await toTop();
  });
  await step('מועדפים', async () => {
    const star = page.locator('button.favorite-btn').first();
    if (await star.count()) {
      await click(star, 700);
      await say('כוכב מוסיף את התלמידה למועדפים — גישה מהירה מהתפריט', 3000);
      await nav('/favorites', 1500);
      await say('המועדפים שלי', 2200);
    }
  });

  await chapter('טבלת תלמידות', 'כל הנתונים בתצוגה אחת');
  await nav('/students-table');
  await say('טבלת תלמידות בסגנון Excel: סינון לפי מסלול, שנה או כיתה, ומיון חופשי', 3800);
  await step('טבלה', async () => {
    await point(byText('button', 'לפי כיתה'), 700);
    await point(byText('button', 'ייצוא Excel'), 700);
    await say('ייצוא ל-Excel והדפסה בלחיצה אחת', 2800);
    await unring();
    await scroll(450);
    await say('עמודות של דרישות, חובות חסרות וממוצע — לכל תלמידה', 3200);
    await toTop();
  });

  await chapter('בוגרות', 'קשר עם הבוגרות');
  await nav('/graduates');
  await say('בוגרות לפי מחזור: פרטי קשר עדכניים, כתובת, ושם אחרי החתונה', 3800);
  await scroll(450);
  await wait(800);
  await toTop();

  await chapter('תשלומים', 'מעקב תשלומי תלמידות');
  await nav('/fees');
  await say('תשלומים לפרקטיקום, לסיורים ולחומרים: מי שילמה, כמה נגבה וכמה נותר', 3800);
  await step('פירוט תשלום', async () => {
    await click(byText('main a, main [class*=card], main li', 'פרקטיקום'), 1600);
    await say('לכל תשלום: סינון לפי מצב, תשלומים חלקיים, ייצוא לאקסל ותשלום בכרטיס', 4000);
    await point(byText('button', 'עדיין חייבות'), 700);
    await click(byText('button', 'עדיין חייבות'), 1400);
    await point(byText('button', 'רישום תשלום'), 900);
    await say('רישום תשלום ידני, או תשלום מאובטח בכרטיס', 3000);
    await unring();
  });
};

CHAPTERS.teachers = async () => {
  await chapter('מורות', 'פרופיל ומערכת אישית');
  await nav('/teachers/search');
  await say('רשימת המורות עם תחום, טלפון ומייל, וייצוא לאקסל', 3200);
  await step('פרופיל מורה', async () => {
    await click(byText('main a, main li, main [class*=card], main [class*=item]', 'רבקה אהרונסון'), 1800);
    await say('פרופיל מורה: כמה שיעורים השבוע, באילו כיתות — ואיפה היא נמצאת עכשיו', 4000);
    await point(page.locator('main').getByText('איפה היא עכשיו').first(), 900);
    await unring();
    await scroll(500);
    await say('המערכת השבועית שלה, עם תאריך עברי לכל יום. אפשר לשמור כ-PDF', 3600);
    await toTop();
  });
};

CHAPTERS.schedule = async () => {
  await chapter('מערכת שעות', 'שיעורים, מסלולים וחדרים');
  await nav('/schedule');
  await say('מערכת השעות של כל כיתה, שבוע אחרי שבוע', 3000);
  await step('כיתות', async () => {
    await click(byText('main button', 'ו1'), 1500);
    await say('מעבר בין כיתות בלחיצה, או תצוגה לפי יום', 2800);
    await click(byText('main button', 'לפי יום'), 1800);
    await point(byText('main button', 'ניהול שיעורים'), 900);
    await say('ניהול שיעורים: סדרות שבועיות, זיהוי התנגשויות של מורה או כיתה, והעתקה לכל השנה', 4200);
    await unring();
  });
  await step('מערכות מסלולים', async () => {
    await click(byText('main a, main button', 'מערכות שעות למסלולים'), 1800);
    await say('מערכת נפרדת לכל מסלול ושנה, עם חדר לכל שיעור וייבוא מאקסל', 3800);
    await click(byText('main button, main label, main option, main [class*=chip]', 'גרפיקה'), 1600).catch(() => {});
    await scroll(400);
    await wait(1200);
    await toTop();
  });

  await chapter('לוח רוחבי', 'מה קורה בסמינר עכשיו');
  await nav('/schedule/now');
  await say('כל מה שקורה בסמינר היום במסך אחד: מערכת קודש, מסלולים, חדרים ואירועים', 4000);
  await step('עכשיו', async () => {
    await point(page.locator('main').getByText('שיעורים מתקיימים').first(), 1000);
    await say('פאנל "עכשיו": אילו שיעורים מתקיימים ברגע זה, באיזה חדר, ומה הבא בתור', 3800);
    await unring();
    await scroll(450);
    await say('ציר זמן של היום, עם סימון השעה הנוכחית', 3200);
    await click(byText('main button', 'לפי שעות'), 1500).catch(() => {});
    await toTop();
  });

  await chapter('מפת חדרים', 'תפוסה ושיבוץ');
  await nav('/schedule/rooms');
  await say('מפת החדרים לפי קומות. בוחרים תאריך ושעות ובודקים מה פנוי', 3600);
  await step('בדיקת תפוסה', async () => {
    await click(page.locator('main button', { hasText: /^\s*בדיקת תפוסה\s*$/ }).first(), 1800);
    await say('ירוק — פנוי, אדום — תפוס. שיבוץ חופף נחסם', 3600);
    await scroll(500);
    await say('לחיצה על חדר מאפשרת לעדכן פרטים או להוסיף שיבוץ', 3200);
    await toTop();
  });

  await chapter('הדפסת מערכות', 'לכל מורה ולכל חדר');
  await nav('/schedule/print-sheets');
  await say('מערכת אישית לכל מורה, לכל חדר, וטבלה יומית של כל החדרים', 3600);
  await step('הדפסה', async () => {
    await point(byText('button', 'שליחה במייל לכל המורות'), 900);
    await say('הדפסה של כל הדפים יחד, או שליחה במייל לכל מורה', 3200);
    await unring();
    await click(byText('main button', 'לפי חדר'), 1600);
    await scroll(400);
    await wait(900);
    await toTop();
  });
};

CHAPTERS.calendar = async () => {
  await chapter('לוח שנה', 'לפי הלוח העברי');
  await nav('/calendar/personal');
  await say('לוח שנה חודשי לפי הלוח העברי, עם חגים ואירועי הסמינר', 3600);
  await step('גיליונות', async () => {
    await point(byText('main button', 'חתונות'), 900);
    await say('גיליונות: לוח אישי, אירועים, מבחנים, חתונות וימי הולדת', 3600);
    await click(byText('main button', 'חתונות'), 1400);
    await click(byText('main button', 'כל הגיליונות'), 1200);
    await point(byText('main button', '+ אירוע'), 900);
    await say('הוספת משימה, מבחן או אירוע — ואפשר גם להעלות לוח שנה שלם מאקסל', 3800);
    await unring();
  });
};

CHAPTERS.attendance = async () => {
  await chapter('נוכחות', 'מהדף המודפס ועד הדוח');
  await page.goto(cfg.baseUrl + '/attendance/print');
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(1500);
  await say('דפי נוכחות שבועיים לכל מורה וכיתה, עם ברקוד לכל שיעור — מוכנים להדפסה', 4000);
  await step('דף נוכחות', async () => {
    await point(byText('button', 'הדפסת כל דפי השבוע'), 900);
    await unring();
    await click(page.locator('.sheet-header-row').first(), 1500);
    await say('לכל יום יש ברקוד שיעור. אפשר גם למלא ידנית בלי סריקה', 3400);
    await click(page.locator('a.manual-fill-btn').first(), 2000);
  });
  await page.waitForLoadState('networkidle').catch(() => {});
  await step('רישום נוכחות', async () => {
    await say('המורה סורקת את ברקוד השיעור — והשיעור נפתח עם רשימת הכיתה', 3800);
    const rows = page.locator('.class-row');
    await click(rows.nth(1).locator('button', { hasText: 'נעדרת' }), 900);
    await say('מסמנים רק את מי שנעדרה או איחרה. כל השאר נרשמות כנוכחות', 3600);
    await click(rows.nth(4).locator('button', { hasText: 'מאחרת' }), 900);
    await point(page.locator('.session-stats'), 1200);
    await say('בסריקה עם מצלמה או סורק — ברקוד תלמידה רושם אותה מיד', 3400);
    await unring();
  });

  await chapter('נוכחות תלמידות', 'סף, חריגות ומכתבים');
  await nav('/attendance/students');
  await say('ממוצעי נוכחות לקודש ולמסלול, וסף מינימום שאפשר לקבוע', 3600);
  await step('דוח נוכחות', async () => {
    await point(page.locator('main').getByText('חרגו מהסף').first(), 900);
    await say('המערכת מזהה מי חרגה מהסף ומי קרובה לחריגה. היעדרות בחופשה מאושרת לא נספרת', 4200);
    await unring();
    await scroll(500);
    await point(byText('main button', 'מכתב התרעה'), 900);
    await say('הפקת מכתב התרעה או מכתב נזיפה לתלמידה בלחיצה', 3400);
    await unring();
    await click(byText('main button', 'לפי שיעורים'), 1800);
    await say('ואחוז נוכחות לכל שיעור', 2600);
    await toTop();
  });
};

CHAPTERS.exams = async () => {
  await chapter('מבחנים וציונים', 'ברקוד אישי לכל מבחן');
  await nav('/exams');
  await say('לכל תלמידה ברקוד אישי בכל מבחן — הציון נרשם בסריקה', 3600);
  await step('רשימת מבחנים', async () => {
    await click(byText('main button', 'חודש אחרון'), 1500);
    await click(page.locator('main .exam-item, main li, main [class*=exam-row], main [class*=exam-card]').first(), 1500).catch(() => {});
    await say('ברקודים להדפסה, פתיחת המבחן לקיוסק ורישום להשלמות', 3600);
    await scroll(500);
    await say('סיכום ציונים לפי מבחן, ומי עוד לא נבחנה', 3400);
    await toTop();
  });
  await step('הזנת ציונים', async () => {
    await click(byText('main button, main a', 'הזנת ציונים ידנית'), 1800);
    await say('הזנת ציונים ידנית מהירה: Enter עובר לתלמידה הבאה', 3200);
    const pick = page.locator('main a, main button, main li', { hasText: 'מבחן אמצע' }).first();
    if (await pick.count()) await click(pick, 1500);
    await scroll(400);
    await wait(1000);
    await toTop();
  });
  await step('סריקת ציון', async () => {
    await page.goto(cfg.baseUrl + '/exams/scan');
    await wait(1600);
    await say('או סריקה: מצלמה או סורק, וכתיבת הציון', 3000);
  });
};

CHAPTERS.approvals = async () => {
  await chapter('אישורים', 'הגשה ← אישור ← הפקה');
  // קיוסק: תלמידה מגישה בקשה בעצמה
  await page.goto(cfg.baseUrl + '/kiosk');
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(1200);
  await say('עמדת קיוסק לתלמידות: כל תלמידה נכנסת עם תעודת הזהות שלה', 3400);
  await step('קיוסק', async () => {
    await click(byText('*', 'לחצי להתחלה'), 1000);
    await typeSlow(page.locator('input[placeholder="000000000"]'), '310079199', 120);
    await click(byText('button', 'המשך'), 1800);
    await say('בקיוסק היא רואה את האישורים שלה, מבקשת אישור חדש, נרשמת להשלמת מבחן ומשלמת חיובים', 4600);
    await click(byText('button', 'בקשת אישור'), 1200);
    await click(byText('button', 'אישור נוכחות'), 700);
    await typeSlow(page.locator('main input:visible').first(), 'להגשה למקום העבודה', 70);
    await say('בוחרת סוג אישור, כותבת למה צריך — ושולחת', 2600);
    await click(byText('button', 'שליחת הבקשה'), 2200);
    await say('הבקשה עוברת למזכירות לטיפול', 2600);
    await click(byText('button', 'יציאה'), 1200).catch(() => {});
  });

  // מזכירות: מאשרות ומפיקות
  await page.goto(cfg.baseUrl + '/approvals/workflow');
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(1400);
  await say('במסך הבקשות: ממתינות, מאושרות, נדחו והופקו', 3400);
  await step('אישור בקשה', async () => {
    const req = page.locator('main .request-card, main [class*=request]', { hasText: 'לוי טובי' }).filter({ hasText: 'אישור נוכחות' }).first();
    const target = (await req.count()) ? req : page.locator('main [class*=request]').first();
    await point(target, 1200);
    await click(target.locator('button', { hasText: 'אשר' }).first(), 1500);
    await say('לפני האישור רואים את נוסח המסמך, ואפשר לערוך אותו', 3800);
    await click(page.locator('.modal button', { hasText: 'אשר בקשה' }), 1800);
    await say('הבקשה אושרה ועברה ל"ממתינות להפקה"', 3000);
    await click(byText('main button.stat-card', 'אושרו'), 1600);
    const issue = page.locator('main button', { hasText: 'הפק ונדפס' }).first();
    await point(issue, 900);
    await say('הפקה והדפסה על נייר המכתבים, בגודל A5 עם חתימה — והבקשה נסגרת', 4000);
    await unring();
  });

  await step('אישורים לכמה תלמידות', async () => {
    await nav('/approvals');
    await say('הפקת אישורים לכמה תלמידות בבת אחת, עם משתנים כמו שם, ת.ז. ומסלול', 3800);
    const opts = page.locator('.student-row');
    await click(opts.nth(1), 500);
    await click(opts.nth(3), 900);
    await scroll(500);
    await wait(1200);
    await toTop();
  });
  await step('אישור אישי', async () => {
    await page.goto(cfg.baseUrl + '/approvals/single');
    await page.waitForLoadState('networkidle').catch(() => {});
    await wait(1400);
    await say('אישור אישי — למשל אישור רווקה — עם נוסח שאפשר לערוך ותצוגה מקדימה', 3800);
    await scroll(600);
    await wait(1400);
  });
};

CHAPTERS.communication = async () => {
  await chapter('תקשורת בצוות', 'הודעות, דפים ומשימות');
  await nav('/messages');
  await say('הודעות פנימיות בין אנשי הצוות, עם קבצים מצורפים', 3400);
  await step('הודעות', async () => {
    await point(byText('main button', 'למשימות שלי'), 900);
    await say('כל הודעה אפשר להפוך למשימה אישית בלחיצה', 3000);
    await unring();
  });
  await nav('/pages');
  await say('דפים: נהלים ומידע לצוות, פרטיים או ציבוריים', 3200);
  await step('דף', async () => {
    await click(byText('main a, main [class*=card], main li', 'נהלים'), 1600);
    await wait(1200);
  });
};

CHAPTERS.management = async () => {
  await chapter('ניהול', 'דוחות, הרשאות וגיבויים');
  await nav('/reports');
  await say('דוחות ותמונת מצב: ממוצעים לפי כיתה ומבחן, ורשימת ציונים מלאה', 3800);
  await step('דוח כיתה', async () => {
    await scroll(450);
    await wait(1200);
    await toTop();
  });
  await nav('/database');
  await say('מסד נתונים: כל הנתונים לפי מסלול או לפי כיתה', 3000);
  await step('מסד נתונים', async () => {
    const sel = page.locator('select:visible');
    await point(sel.first(), 500);
    await sel.first().selectOption('גרפיקה');
    await wait(500);
    await point(sel.nth(1), 500);
    await sel.nth(1).selectOption('א');
    await wait(500);
    await click(byText('main button', 'הצג נתונים'), 1800);
  });

  await nav('/admin');
  await say('ניהול מערכת: מסלולים ודרישות, תלמידות, סוגי אישורים, מורות ומערכת שעות', 4000);
  await step('לשוניות ניהול', async () => {
    for (const tab of ['תלמידות', 'סוגי אישורים', 'משתמשות', 'הרשאות']) {
      await click(page.locator('main button', { hasText: new RegExp(`^\\s*${tab}\\s*$`) }).first(), 1500);
      if (tab === 'תלמידות') await say('ייבוא תלמידות מאקסל והעלאת שנתון בלחיצה אחת', 3200);
      if (tab === 'משתמשות') await say('משתמשות ותפקידים: מזכירה, רכזת, מורה ועוד', 3000);
      if (tab === 'הרשאות') await say('הרשאות צפייה ושינוי לכל תחום, לכל תפקיד', 3400);
    }
  });
  await nav('/search/advanced');
  await say('חיפוש מתקדם שמשלב כמה תנאים יחד', 2800);
  await nav('/backups');
  await say('גיבוי אוטומטי כל לילה, ושחזור בלחיצה', 3000);
  await nav('/integrations');
  await say('ייצוא ללוח שנה של גוגל ואאוטלוק, ייצוא נתונים, כניסה עם Google והתראות Push', 4000);
  await scroll(450);
  await wait(800);
};

CHAPTERS.equipment = async () => {
  await chapter('ועוד: השאלת ציוד', 'ניהול ציוד הסטודיו', 1700);
  await nav('/equipment', 1400);
  await say('ניהול ציוד עם ברקוד לכל פריט, השאלה עצמית בקיוסק ומעקב איחורים', 4000);
};

CHAPTERS.outro = async () => {
  const o = cfg.outro;
  await page.evaluate(() => window.__dv.hideCaption());
  const lines = o.lines.map(l => `<div>${l}</div>`).join('');
  await card(`${logo('small')}<h1>${o.title}</h1><div class="lines">${lines}</div>
    <div class="mail">${o.email}</div>`, 9000);
};

// ---------- הגרסה הקצרה: ארבעה תהליכים שלמים ----------
// DEMO_VERSION=short node record-demo.js
CHAPTERS.s_intro = async () => {
  const i = cfg.intro;
  await page.evaluate(() => window.__dv.hideCaption());
  // עד היום: בלאגן של אקסלים, דפים ופתקים — ואז סדר
  await page.evaluate(m => window.__dv.mess(m), cfg.mess);
  if (process.env.DEMO_SNAP) {
    for (const [ms, n] of [[2200, 'a'], [2400, 'b'], [2000, 'c'], [1600, 'd'], [2500, 'e']]) {
      await page.waitForTimeout(ms);
      await page.screenshot({ path: path.join(OUT_DIR, 'snaps', '000' + n + '.jpg'), type: 'jpeg', quality: 55 });
    }
  } else await wait(10700);
  await card(`${logo('big')}
    <div class="sub">${i.subtitle}</div><div class="chips"><span>${i.note}</span></div>`, 4200);
  await hideCard();
  await page.locator('button[type=submit]').click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 15000 });
  await page.waitForLoadState('networkidle').catch(() => {});
};

CHAPTERS.s_approvals = async () => {
  await chapter('אישורים', 'מהבקשה ועד האישור המודפס', 1700);
  await page.goto(cfg.baseUrl + '/kiosk');
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(600);
  await say('תלמידה ניגשת לקיוסק ומקלידה תעודת זהות', 1200, 1);
  await click(byText('*', 'לחצי להתחלה'), 500);
  await typeSlow(page.locator('input[placeholder="000000000"]'), '310079199', 70);
  await click(byText('button', 'המשך'), 1000);
  await say('בוחרת "בקשת אישור"', 600, 1);
  await click(byText('button', 'בקשת אישור'), 600);
  await click(byText('button', 'אישור נוכחות'), 400);
  await say('סוג האישור, ולמה צריך אותו — ושולחת', 200, 1);
  await typeSlow(page.locator('main input:visible').first(), 'להגשה למקום העבודה', 45);
  await click(byText('button', 'שליחת הבקשה'), 1400);

  await page.goto(cfg.baseUrl + '/approvals/workflow');
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(500);
  await say('הבקשה מגיעה מיד למזכירות', 1600, 2);
  const req = page.locator('main [class*=request]', { hasText: 'לוי טובי' }).filter({ hasText: 'אישור נוכחות' }).first();
  await click(req.locator('button', { hasText: 'אשר' }).first(), 900);
  await say('המזכירה רואה את נוסח האישור עם הפרטים של התלמידה — ומאשרת', 2600, 2);
  await click(page.locator('.modal button', { hasText: 'אשר בקשה' }), 1000);
  await click(byText('main button.stat-card', 'אושרו'), 900);
  await say('הפקה והדפסה על נייר המכתבים של הסמינר, עם חתימה', 300, 3);
  await click(page.locator('main button', { hasText: 'הפק ונדפס' }).first(), 1400);
  await click(byText('main button.stat-card', 'הופקו'), 900);
  await say('האישור הופק, והבקשה נסגרה', 2200, 3);
};

CHAPTERS.s_attendance = async () => {
  await chapter('נוכחות', 'מהדף המודפס ועד הדוח', 1700);
  await page.goto(cfg.baseUrl + '/attendance/print');
  await page.waitForLoadState('networkidle').catch(() => {});
  await wait(500);
  await say('לכל מורה דף נוכחות שבועי, עם ברקוד לכל שיעור', 900, 1);
  await click(page.locator('.sheet-header-row').first(), 900);
  await click(page.locator('a.manual-fill-btn').first(), 1200);
  await page.waitForLoadState('networkidle').catch(() => {});
  await say('סורקים את ברקוד השיעור — ורשימת הכיתה נפתחת', 1400, 2);
  const rows = page.locator('.class-row');
  await click(rows.nth(1).locator('button', { hasText: 'נעדרת' }), 500);
  await click(rows.nth(4).locator('button', { hasText: 'מאחרת' }), 500);
  await say('מסמנים רק נעדרות ומאחרות. כל השאר נוכחות', 1600, 3);
  await click(byText('button', 'סיימתי נעדרות'), 700);
  await click(byText('button', 'סיים ושמור נוכחות'), 1000);
  await say('הנוכחות נשמרה', 1800, 3);
  await nav('/attendance/students', 900);
  await say('בדוח: אחוזי נוכחות, סף מינימום, ומי חרגה או קרובה לחריגה', 2000, 4);
  await scroll(450, 900);
  await point(byText('main button', 'מכתב התרעה'), 600);
  await say('ומכתב התרעה לתלמידה — בלחיצה אחת', 2000, 4);
  await unring();
};

CHAPTERS.s_exams = async () => {
  await chapter('מבחנים וציונים', 'מהברקוד ועד הממוצע', 1700);
  await nav('/exams', 900);
  await say('לכל תלמידה ברקוד אישי בכל מבחן', 900, 1);
  await click(page.locator('.exam-row', { hasText: 'מבחן מעשי' }).first(), 1300);
  await say('מזינים ציונים — בסריקה, או ידנית ברצף', 400, 2);
  await click(page.locator('.exam-row', { hasText: 'מבחן מעשי' }).first().locator('button[title="הזנת ציונים ידנית"]'), 1200);
  await page.waitForLoadState('networkidle').catch(() => {});
  const inputs = page.locator('input.grade-input');
  const grades = ['92', '88', '95', '79', '100'];
  const n = Math.min(grades.length, await inputs.count());
  await click(inputs.first(), 200);
  for (let i = 0; i < n; i++) {
    await inputs.nth(i).pressSequentially(grades[i], { delay: Math.round(110 * cfg.pace) });
    await page.keyboard.press('Enter');
    await wait(250);
  }
  await say('Enter עובר לתלמידה הבאה', 600, 2);
  await click(byText('button', 'שמירת הציונים'), 1000);
  await say('הציונים נשמרו', 900, 2);
  await nav('/exams', 900);
  await point(page.locator('.exam-row', { hasText: 'מבחן מעשי' }).first(), 600);
  await say('הממוצע מתעדכן מיד, ובסיכום רואים מי עוד לא נבחנה', 2400, 3);
  await unring();
};

CHAPTERS.s_rooms = async () => {
  await chapter('חדרים ומערכת שעות', 'כל חדר, כל שעה', 1700);
  await nav('/schedule/rooms', 900);
  await say('בוחרים תאריך ושעות ובודקים אילו חדרים פנויים', 300, 1);
  const times = page.locator('main input[type=time]');
  await click(times.nth(0), 100);
  await times.nth(0).fill('14:00');
  await click(times.nth(1), 100);
  await times.nth(1).fill('15:30');
  const checked = page.waitForResponse(r => r.url().includes('/room-bookings?'), { timeout: 8000 }).catch(() => {});
  await click(page.locator('main button', { hasText: /^\s*בדיקת תפוסה\s*$/ }).first(), 200);
  await checked;
  // באתר המסך מתעדכן רק באינטראקציה הבאה (באג ידוע), ולכן שולחים אירוע קלט שקט
  await page.waitForTimeout(300);
  await page.evaluate(() => document.querySelector('main input[type=time]')?.dispatchEvent(new Event('input', { bubbles: true })));
  await wait(900);
  await scroll(380, 900);
  await say('ירוק — פנוי, אדום — תפוס', 1600, 1);
  const freeRow = page.locator('tr.room-free').first();
  await freeRow.waitFor({ state: 'visible', timeout: 10000 });
  await point(freeRow, 500);
  await click(freeRow.locator('button.assign-button'), 800);
  await say('משבצים את החדר הפנוי', 300, 2);
  const dlg = page.locator('.dialog');
  await typeSlow(dlg.locator('input[name=title]'), 'ישיבת צוות חודשית', 50);
  await dlg.locator('input[name=startTime]').fill('14:00');
  await dlg.locator('input[name=endTime]').fill('15:30');
  await wait(500);
  await click(dlg.locator('button[type=submit]'), 300);
  // באתר החלון נסגר רק באינטראקציה הבאה (באג ידוע), ולכן שולחים אירוע קלט שקט כדי לרענן את המסך
  await page.waitForResponse(r => r.url().includes('/room-bookings') && r.request().method() === 'GET', { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => document.querySelector('.dialog input[name=title]')?.dispatchEvent(new Event('input', { bubbles: true })));
  await page.locator('.overlay .dialog').waitFor({ state: 'hidden', timeout: 5000 });
  await wait(600);
  const booked = page.locator('tr', { hasText: 'ישיבת צוות חודשית' }).first();
  await point(booked, 400);
  await say('השיבוץ נשמר, והחדר מסומן כתפוס. שיבוץ חופף נחסם', 2400, 2);
  await unring();
  await nav('/schedule/now', 900);
  await say('ובלוח הרוחבי: כל מה שקורה בסמינר עכשיו, במסך אחד', 2600, 3);
};

CHAPTERS.s_outro = async () => {
  await CHAPTERS.outro();
  // מעבר רך בין השקופיות בלי לחשוף את האתר שמאחור
  await page.evaluate(() => { const b = document.querySelector('#dv-card .box'); b.style.transition = 'opacity .5s'; b.style.opacity = '0'; });
  await wait(550);
  // בסוף בסוף: MCP
  const m = cfg.mcp;
  await page.evaluate(h => { window.__dv.card(h); requestAnimationFrame(() => { document.querySelector('#dv-card .box').style.opacity = '1'; }); },
    `<h1 class="mcp-title">${m.title}</h1><img class="logo mcp" src="${MCP_LOGO}" alt="MCP"><div class="mcp-tag">${m.tagline}</div><div class="mail mcp-mail">${cfg.outro.email}</div>`);
  await wait(8000);
};

// ---------- הרצה ----------
(async () => {
  fs.rmSync(RAW_DIR, { recursive: true, force: true });
  fs.mkdirSync(RAW_DIR, { recursive: true });
  fs.rmSync(path.join(OUT_DIR, 'snaps'), { recursive: true, force: true });
  fs.mkdirSync(path.join(OUT_DIR, 'snaps'), { recursive: true });
  const browser = await chromium.launch({ args: ['--font-render-hinting=none'] });
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    recordVideo: { dir: RAW_DIR, size: { width: W, height: H } },
  });
  await context.addInitScript({ path: path.join(__dirname, 'overlay.js') });
  // חלונות קופצים (הדפסה) נסגרים מיד, כדי שלא יפריעו להקלטה
  page = await context.newPage();
  context.on('page', p => { if (p !== page) p.close().catch(() => {}); });
  page.on('dialog', d => d.accept().catch(() => {}));

  await page.goto(cfg.baseUrl + '/login');
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.evaluate(() => window.__dv.card('')); // מסך כהה עד שהפתיחה מתחילה

  const SHORT = process.env.DEMO_VERSION === 'short';
  const order = SHORT
    ? ['s_intro', 's_attendance', 's_exams', 's_rooms', 's_approvals', 's_outro']
    : ['intro', 'home', 'students', 'teachers', 'schedule', 'calendar', 'attendance', 'exams', 'approvals', 'communication', 'management', 'equipment', 'outro'];
  for (const name of order) {
    const isIntro = name === 'intro' || name === 's_intro';
    if (only.length && !only.includes(name) && !isIntro) continue;
    if (only.length && isIntro && !only.includes(name)) {
      // בלי פתיחה: רק כניסה
      await page.evaluate(() => window.__dv.hideCard());
      await page.locator('button[type=submit]').click();
      await page.waitForURL(u => !u.pathname.startsWith('/login'));
      continue;
    }
    log('פרק:', name);
    await step(name, CHAPTERS[name]);
  }

  const video = page.video();
  await context.close();
  await browser.close();
  const src = await video.path();
  const dest = path.join(OUT_DIR, only.length ? `part-${only.join('-')}.webm` : SHORT ? 'demo-short.webm' : 'demo.webm');
  fs.copyFileSync(src, dest);
  log('נשמר:', dest);
  if (failures.length) { log('שלבים שנכשלו:'); failures.forEach(f => log('  -', f)); }
})();
