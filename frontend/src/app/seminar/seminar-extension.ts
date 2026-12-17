import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Routes } from '@angular/router';
import type { AuthUser } from '../services/auth.service';

/** קישור נוסף בתפריט הצד */
export interface SeminarNavLink {
  path: string;
  label: string;
  /** תוכן SVG בגודל 24x24 (path, circle וכו') */
  icon: string;
  visible?: (user: AuthUser | null) => boolean;
}

/**
 * נקודת החיבור של קוד ייחודי לסמינר בממשק.
 * הבסיס מגיע עם הרחבה ריקה (seminar/index.ts). ריפו של סמינר (או הדמו) מחליף את index.ts
 * ומוסיף קבצים משלו בתיקייה הזו, בלי לשנות קבצים משותפים, כך שעדכונים מהבסיס לא מתנגשים.
 * כל השדות לא חובה.
 */
export interface SeminarExtension {
  /** מסכים מחוץ למסגרת המערכת (בלי התחברות), למשל מסך סיום התנסות */
  publicRoutes?: Routes;
  /** מסכים בתוך המערכת, אחרי התחברות */
  shellRoutes?: Routes;
  interceptors?: HttpInterceptorFn[];
  /** נתיבים שמוצגים בלי תפריט ופס עליון, כמו מסך הכניסה */
  fullscreenPaths?: string[];
  navLinks?: SeminarNavLink[];
  /** תגית קצרה ליד שם הסמינר בפס העליון */
  topbarBadge?: (user: AuthUser | null) => string | null;
  /** שגיאת שרת שפירושה "לא מחוברת" (בנוסף ל-401) */
  isSignedOutError?: (error: HttpErrorResponse) => boolean;
  /** לאן להפנות מבקרת שלא מחוברת, במקום דף הנחיתה */
  signedOutRedirect?: () => string | null;
}
