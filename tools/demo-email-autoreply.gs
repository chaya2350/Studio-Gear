/**
 * מענה אוטומטי לבקשות "התרשמות" — Google Apps Script לתיבת המייל של MCP.
 *
 * מי ששולחת מייל שהנושא שלו "התרשמות" ובגוף המייל שם הסמינר, מקבלת תוך כמה דקות
 * קישור אישי לגרסת הניסיון, בתוקף לשבוע, שבו מופיע "שלום, סמינר <השם>".
 *
 * התקנה (פעם אחת, מחשבון ה-Gmail של MCP): ראו docs/DEMO.md, "מענה אוטומטי במייל".
 */

// ── הגדרות ──
const DEMO_SITE = 'https://YOUR-DEMO-SITE.onrender.com'; // כתובת אתר הדמו
const LINK_DAYS = 7;
const SUBJECT_WORD = 'התרשמות';
const DONE_LABEL = 'דמו נשלח';
// מפתח הניהול (DEMO_ADMIN_KEY) נשמר בהגדרות הסקריפט ולא בקוד:
// Project Settings → Script Properties → DEMO_ADMIN_KEY

function checkDemoRequests() {
  const label = GmailApp.getUserLabelByName(DONE_LABEL) || GmailApp.createLabel(DONE_LABEL);
  const threads = GmailApp.search(`subject:"${SUBJECT_WORD}" -label:"${DONE_LABEL}" newer_than:7d in:inbox`, 0, 20);
  for (const thread of threads) {
    const message = thread.getMessages()[0];
    const from = message.getFrom();
    if (/no-?reply|mailer-daemon|postmaster/i.test(from) || from.includes(Session.getActiveUser().getEmail())) {
      thread.addLabel(label);
      continue;
    }
    const seminary = seminaryNameFromBody(message.getPlainBody());
    if (!seminary) {
      message.reply('שלום,\n\nכדי שנוכל לשלוח קישור לגרסת הניסיון, נא לכתוב בגוף המייל את שם הסמינר.\n\nבברכה,\nMCP — לא רק לפתח, לפתור.');
      thread.addLabel(label);
      continue;
    }
    const link = createDemoLink(seminary);
    const until = Utilities.formatDate(new Date(link.expires_at), 'Asia/Jerusalem', 'dd/MM/yyyy');
    const title = /^סמינר/.test(seminary) ? seminary : `סמינר ${seminary}`;
    message.reply(
      `שלום ${title},\n\n` +
      `תודה על ההתעניינות! זה הקישור האישי שלכם לגרסת הניסיון של המערכת:\n${link.url}\n\n` +
      `הקישור בתוקף עד ${until}. אין צורך בסיסמה, פשוט לוחצים ונכנסים.\n` +
      `במערכת יש נתוני דוגמה, ואפשר לנסות הכול בחופשיות.\n\n` +
      `נשמח לעמוד לשירותכם בכל שאלה.\nבברכה,\nMCP — לא רק לפתח, לפתור.`,
      {
        htmlBody:
          `<div dir="rtl" style="font-family:Arial,sans-serif;font-size:15px;line-height:1.7">` +
          `<p>שלום ${escapeHtml(title)},</p>` +
          `<p>תודה על ההתעניינות! זה הקישור האישי שלכם לגרסת הניסיון של המערכת:</p>` +
          `<p><a href="${link.url}" style="display:inline-block;background:#2f5f8f;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:bold">כניסה לגרסת הניסיון</a></p>` +
          `<p>הקישור בתוקף עד <b>${until}</b>. אין צורך בסיסמה, פשוט לוחצים ונכנסים.<br>במערכת יש נתוני דוגמה, ואפשר לנסות הכול בחופשיות.</p>` +
          `<p>נשמח לעמוד לשירותכם בכל שאלה.<br>בברכה,<br>MCP — לא רק לפתח, לפתור.</p></div>`
      }
    );
    thread.addLabel(label);
  }
}

// השורה הראשונה בגוף המייל שאינה ריקה, בלי "שם הסמינר:" ובלי חתימות של הטלפון
function seminaryNameFromBody(body) {
  const lines = String(body || '').split(/\r?\n/).map(l => l.trim())
    .filter(l => l && !l.startsWith('>') && !/^(נשלח מ|sent from|--)/i.test(l));
  if (!lines.length) return '';
  return lines[0].replace(/^(שם\s*(ה)?סמינר|סמינר)\s*[:：-]\s*/, '').replace(/[<>]/g, '').slice(0, 60).trim();
}

function createDemoLink(seminary) {
  const key = PropertiesService.getScriptProperties().getProperty('DEMO_ADMIN_KEY');
  if (!key) throw new Error('חסר DEMO_ADMIN_KEY בהגדרות הסקריפט');
  const response = UrlFetchApp.fetch(`${DEMO_SITE}/demo-admin/links`, {
    method: 'post',
    contentType: 'application/json',
    headers: { 'X-Demo-Admin-Key': key },
    payload: JSON.stringify({ label: seminary, days: LINK_DAYS }),
    muteHttpExceptions: true
  });
  if (response.getResponseCode() !== 200) throw new Error(`יצירת הקישור נכשלה: ${response.getContentText()}`);
  return JSON.parse(response.getContentText());
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

// הפעלה חד-פעמית: בדיקה של תיבת הדואר כל 5 דקות
function installTrigger() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('checkDemoRequests').timeBased().everyMinutes(5).create();
}
