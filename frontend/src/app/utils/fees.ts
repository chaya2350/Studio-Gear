// לוגיקה טהורה למסכי התשלומים — נבדקת ב-frontend/test/fees.test.ts

// בלי ייבוא מקבצי utils אחרים: הקובץ נטען גם בבדיקות node וגם ב-ng build

export type FeeStatus = 'unpaid' | 'partial' | 'paid';
export type FeeStatusFilter = 'all' | 'open' | FeeStatus;
export type PaymentMethod = 'cash' | 'check' | 'transfer' | 'credit' | 'other';

export interface FeeGroup { track: string; year: string; count: number; }
export interface FeeTarget { track: string; year: string; }

export interface FeePaymentRow {
  id: number; amount: number; method: PaymentMethod; method_label: string;
  paid_at: string; note: string | null; recorded_by: string | null;
}

export interface FeeStudentRow {
  charge_id: number; student_id: number; name: string; id_number: string;
  track: string; year: string; phone: string;
  amount: number; paid: number; balance: number; status: FeeStatus;
  payments: FeePaymentRow[];
}

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'מזומן',
  check: 'צ\'ק',
  transfer: 'העברה בנקאית',
  credit: 'אשראי',
  other: 'אחר',
};

export const STATUS_LABELS: Record<FeeStatus, string> = {
  unpaid: 'לא שילמה',
  partial: 'שילמה חלק',
  paid: 'שילמה',
};

export const STATUS_FILTER_LABELS: Record<FeeStatusFilter, string> = {
  all: 'כולן',
  open: 'עדיין חייבות',
  unpaid: 'לא שילמו',
  partial: 'שילמו חלק',
  paid: 'שילמו',
};

const shekelFormat = new Intl.NumberFormat('he-IL', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function formatShekels(value: number): string {
  return `${shekelFormat.format(Number(value) || 0)} ₪`;
}

/** "אדריכלות א" / "אדריכלות (כל השנים)" */
export function targetLabel(target: FeeTarget, yearLabel: (year: string) => string = y => y): string {
  return target.year ? `${target.track} ${yearLabel(target.year)}` : `${target.track} (כל השנים)`;
}

export const targetKey = (target: FeeTarget) => `${target.track}\u0000${target.year}`;

export function filterFeeRows(
  rows: FeeStudentRow[], status: FeeStatusFilter, query: string,
  nameMatches: (name: string, query: string) => boolean,
): FeeStudentRow[] {
  const q = query.trim();
  return rows.filter(row =>
    (status === 'all' || (status === 'open' ? row.status !== 'paid' : row.status === status))
    && (!q || nameMatches(row.name, q) || row.id_number.includes(q)));
}

export function summarizeRows(rows: FeeStudentRow[]) {
  const sum = (pick: (row: FeeStudentRow) => number) => Math.round(rows.reduce((acc, row) => acc + pick(row), 0) * 100) / 100;
  return {
    count: rows.length,
    paidCount: rows.filter(row => row.status === 'paid').length,
    expected: sum(row => row.amount),
    collected: sum(row => Math.min(row.paid, row.amount)),
    outstanding: sum(row => row.balance),
  };
}

/** חלקי שם הקובץ לפי הסינון במסך: "תשלום פרקטיקום - עדיין חייבות" (מועבר ל-buildExportFileName) */
export function feeExportFileNameParts(title: string, status: FeeStatusFilter, query: string): string[] {
  return [
    `תשלום ${title}`,
    status === 'all' ? '' : `- ${STATUS_FILTER_LABELS[status]}`,
    query.trim() ? `- חיפוש ${query.trim()}` : '',
  ];
}

/** בדיקת סכום שהוקלד לפני שליחה; מחזירה הודעת שגיאה או null */
export function validatePaymentAmount(raw: string | number, balance: number): string | null {
  const value = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,₪\s]/g, ''));
  if (!Number.isFinite(value) || value <= 0) return 'נא להזין סכום חיובי';
  if (Math.round(value * 100) > Math.round(balance * 100)) return `הסכום גבוה מהיתרה (${formatShekels(balance)})`;
  return null;
}
