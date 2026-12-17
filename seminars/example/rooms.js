// מפת חדרים לדוגמה לפרויקט הדמו: כיתות שנים ה' ו-ו', חדרי מסלולים, משרדים והנהלה.
const room = (number, floor, name, capacity, projector, airConditioner, computers = false, usable = true, capacityNeedsConfirmation = false) => ({
  number, floor, name, capacity, projector, airConditioner, computers, usable, capacityNeedsConfirmation
});

const DEFAULT_ROOMS = [
  // קומה 3: מסלולים מקצועיים
  room('310', 3, 'מעבדת מחשבים 1', 28, true, '310', true),
  room('309', 3, 'מעבדת מחשבים 2', 24, true, '309', true),
  room('308', 3, 'סטודיו גרפיקה', 22, true, '308', true),
  room('307', 3, 'סדנת אדריכלות', 20, true, '307', true),
  room('306', 3, 'חדר חינוך מיוחד', 24, true, '306'),
  room('305', 3, 'חדר הוראה', 30, true, '305'),
  room('304', 3, 'אולפן צילום', null, false, '', false, false),
  room('303', 3, 'מחסן ציוד', null, false, '', false, false),
  // קומה 2: כיתות
  room('210', 2, "ה'1", 36, true, '210'),
  room('209', 2, "ה'2", 35, true, '209'),
  room('208', 2, "ו'1", 34, true, '208'),
  room('207', 2, "ו'2", 34, true, '207'),
  room('206', 2, 'הקבצה 1', 20, false, '206'),
  room('205', 2, 'הקבצה 2', 20, false, '205'),
  room('204', 2, 'ספריה', 30, true, '204'),
  room('203', 2, 'חדר עיון', 12, false, '203'),
  // קומה 1: הנהלה ומשרדים
  room('110', 1, 'לשכת המנהלת', null, false, '110', false, false),
  room('109', 1, 'סגנית המנהלת', null, false, '109', false, false),
  room('108', 1, 'מזכירות', null, false, '108', false, false),
  room('107', 1, 'הנהלת חשבונות', null, false, '107', false, false),
  room('106', 1, 'רכזות מסלולים', null, false, '106', false, false),
  room('105', 1, 'יועצת', null, false, '105', false, false),
  room('104', 1, 'חדר ישיבות', 14, true, '104'),
  room('103', 1, 'חדר מורות', null, false, '103', false, false),
  room('102', 1, 'לבורנטית וציוד', null, false, '102', false, false),
  room('101', 1, 'קבלה', null, false, '101', false, false),
  // קומה 0: אולם ופעילות
  room('003', 0, 'אולם כנסים', 180, true, '003'),
  room('002', 0, 'חדר פעילות', 40, false, '002'),
  room('001', 0, 'סטודיו', 20, true, '001'),
];

module.exports = { DEFAULT_ROOMS };
