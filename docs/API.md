# 🔌 API — תיעוד נקודות קצה

> [→ חזרה ל-README](../README.md)

כל הנתיבים תחת `/api` דורשים התחברות (עוגיית `studio_session`) והרשאה מתאימה לתחום.

## חיפוש ומורים
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/search` | חיפוש גלובלי על תלמידות, ציוד, קודי מבחן ומורות |
| GET | `/api/teachers` | רשימת מורות |
| GET | `/api/teachers/:id` | פרטי מורה + שיעורים בשבוע הקרוב |
| GET | `/api/teachers/me` | פרופיל המורה המחוברת + שיעורים |
| POST | `/api/teachers` | יצירת מורה חדשה (כולל התמחות) |
| PUT | `/api/teachers/:id` | עדכון פרטי מורה (כולל התמחות) |
| DELETE | `/api/teachers/:id` | מחיקת מורה (כולל שיעורים ונוכחות) |
| POST | `/api/teachers/import` | ייבוא מורות מאקסל (כולל עמודת התמחות) |

## מערכת שעות ונוכחות
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/schedule?week=YYYY-MM-DD` | כל השיעורים לשבוע |
| POST | `/api/schedule` | הוספת שיעור (מורה+כיתה+יום+שעה+שבוע) |
| PUT | `/api/schedule/:id` | עדכון שיעור |
| DELETE | `/api/schedule/:id` | מחיקת שיעור |
| POST | `/api/schedule/copy-week` | העתקת שיעורי שבוע לשבוע אחר |
| DELETE | `/api/schedule/week/:week_start` | מחיקת כל שיעורי השבוע |
| POST | `/api/schedule/import` | ייבוא מערכת שעות מאקסל |
| GET | `/api/attendance/weekly-sheets?week=` | דפי נוכחות להדפסה (לפי מורה → כיתה → ימים) |
| GET | `/api/attendance/track-weekly-sheets?week=` | דפי נוכחות שבועיים לשיעורי מסלול |
| POST | `/api/attendance/scan-session` | סריקת ברקוד נוכחות (פתיחת/יצירת סשן) |
| GET | `/api/attendance/sessions/:id` | פרטי סשן נוכחות |
| PUT | `/api/attendance/sessions/:id/records` | עדכון רשומות נוכחות |
| POST | `/api/attendance/sessions/:id/lock` | נעילת סשן |
| GET | `/api/students/:id_number/attendance` | סיכום נוכחות לתלמידה |

## ציוד
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/equipment` | כל הציוד |
| GET | `/api/equipment/:id` | פריט לפי ID |
| GET | `/api/equipment/new-barcode` | יצירת ברקוד ייחודי |
| GET | `/api/equipment/:id/barcode` | תמונת ברקוד PNG |
| GET | `/api/equipment/barcode/:barcode` | פריט לפי ברקוד |
| POST | `/api/equipment` | הוספת ציוד |
| PUT | `/api/equipment/:id` | עדכון ציוד |
| DELETE | `/api/equipment/:id` | מחיקת ציוד |
| GET | `/api/subcategories/:category` | תתי-קטגוריות לפי קטגוריה |
| POST | `/api/upload` | העלאת תמונה |

## השאלות
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/loans` | כל ההשאלות |
| GET | `/api/loans/overdue` | השאלות באיחור |
| GET | `/api/loans/equipment/:id` | היסטוריה לפי ציוד |
| POST | `/api/loans` | יצירת השאלה/השכרה |
| PUT | `/api/loans/:id/return` | סימון כהוחזר (נחסם אם יש חיוב פתוח) |
| PUT | `/api/loans/:id/charge` | חיוב כרטיס אשראי |

## קטגוריות
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/categories` | כל הקטגוריות |
| POST | `/api/categories` | הוספת קטגוריה |
| DELETE | `/api/categories/:id` | מחיקת קטגוריה |

## מחשבים ניידים
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/laptops/overdue` | מחשבים שלא הוחזרו |

## תלמידות ואישורים
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/students` | רשימת תלמידות; ניתן לסנן בחיפוש באמצעות `q` |
| GET | `/api/students/:id_number` | פרטי תלמידה לפי מספר זהות |
| POST | `/api/students/import` | ייבוא תלמידות מקובץ Excel |
| GET | `/api/approval-types` | רשימת סוגי האישורים והתבניות |
| POST | `/api/approval-types` | יצירת סוג אישור |
| PUT | `/api/approval-types/:id` | עדכון סוג אישור ותבנית |
| DELETE | `/api/approval-types/:id` | מחיקת סוג אישור |

## הודעות ומשימות אישיות
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/messages/users` | משתמשות פעילות לשליחת הודעה |
| GET | `/api/messages` | הודעות המשתמשת המחוברת |
| POST | `/api/messages` | שליחת הודעה פרטית |
| POST | `/api/messages/:id/reactions` | הוספה או הסרה של תגובת אימוג׳י |
| POST | `/api/messages/:id/tasks` | הוספת הודעה למשימות האישיות עם תאריך יעד |
| GET | `/api/tasks` | משימות אישיות של המשתמשת המחוברת |
| PATCH | `/api/tasks/:id/completion` | סימון משימה כהושלמה או פתוחה |

## לוח שנה
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/calendar-events` | אירועי לוח המערכת |
| POST | `/api/calendar-events/import` | ייבוא אירועים מכל גיליונות קובץ `.xlsx` (`file`) |

## מבחנים
| Method | Endpoint | תיאור |
|--------|----------|--------|
| GET | `/api/exams` | רשימת מבחנים עם ספירת ברקודים וממוצעים |
| POST | `/api/exams` | יצירת מבחן |
| DELETE | `/api/exams/:id` | מחיקת מבחן וכל הברקודים שלו |
| GET | `/api/exams/:id` | פרטי מבחן + רשימת תלמידות עם קוד וציון |
| POST | `/api/exams/:id/codes` | הפקת ברקודים לכיתה/מסלול או לתלמידה בודדת |
| GET | `/api/exam-codes/:code` | פרטי מבחן לפי ברקוד (לסריקה) |
| PUT | `/api/exam-codes/:code/grade` | רישום/עדכון ציון |
| GET | `/api/exam-codes/:code/barcode` | תמונת ברקוד PNG |
| GET | `/api/exams-stats/summary` | ממוצעים לפי תלמידה ומבחן, ומי טרם נבחנה |
| GET | `/api/students/:id_number/exams` | כל המבחנים והציונים של תלמידה |

