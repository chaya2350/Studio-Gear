export type PaymentFrameStatus = 'returned' | 'cancelled';

/**
 * מזהה הודעה מדף החזרה של עמוד התשלום (/payment-gateway/return).
 * מקבלים רק הודעה מהמקור של השרת שלנו ורק עבור העסקה שפתחנו.
 */
export function readPaymentFrameMessage(
  data: unknown, origin: string, expected: { origin: string; sessionId: string },
): PaymentFrameStatus | null {
  if (!expected.origin || origin !== expected.origin) return null;
  if (!data || typeof data !== 'object') return null;
  const message = data as Record<string, unknown>;
  if (message['type'] !== 'studio-payment' || message['sessionId'] !== expected.sessionId) return null;
  return message['status'] === 'returned' || message['status'] === 'cancelled' ? message['status'] : null;
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * פתרון זמני לפיתוח: כשהאפליקציה רצה על localhost ועמוד התשלום חיצוני (PeleCard),
 * כרום חוסם הפניה של iframe מאתר ציבורי חזרה ל-localhost (Private Network Access).
 * במצב כזה פותחים את עמוד התשלום בחלון קופץ, שם החזרה ל-localhost עובדת.
 * בשרת עם כתובת ציבורית ממשיכים להשתמש ב-iframe.
 */
export function shouldUsePaymentPopup(paymentUrl: string): boolean {
  if (!LOCAL_HOSTS.has(window.location.hostname)) return false;
  try {
    return !LOCAL_HOSTS.has(new URL(paymentUrl, window.location.origin).hostname);
  } catch {
    return false;
  }
}

/** פותח חלון קופץ ממורכז לעמוד התשלום. חייב להיקרא מתוך לחיצה של המשתמש, אחרת הדפדפן יחסום. */
export function openPaymentPopup(url: string): Window | null {
  const width = 520, height = 720;
  const left = Math.max(0, window.screenX + (window.outerWidth - width) / 2);
  const top = Math.max(0, window.screenY + (window.outerHeight - height) / 2);
  return window.open(url, 'studio-payment', `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
}

/** האם השאלה עשויה לחייב (ולכן נדרש לשמור כרטיס) — זהה ללוגיקה בשרת. */
export function loanMayCharge(
  loanType: string, items: Array<{ category?: string; subcategory?: string; overdue_price_per_day?: number | null }>,
): boolean {
  const chargeable = items.filter(item => !isChargeExempt(item));
  if (!chargeable.length) return false;
  return loanType === 'rental' || chargeable.some(item => Number(item.overdue_price_per_day || 0) > 0);
}

function isChargeExempt(item: { category?: string; subcategory?: string }): boolean {
  return item.category === 'מחשב נייד'
    || item.category === 'מצלמות אישיות'
    || (item.category === 'ציוד צילום' && item.subcategory === 'מצלמות אישיות');
}
