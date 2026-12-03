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
