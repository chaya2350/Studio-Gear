import { Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';

/** מיתוג המוסד, כפי שהשרת מגדיר אותו (תיקיית seminars/ בשרת) */
export interface Branding {
  name: string;
  shortName: string;
  fullName: string;
  samples: string[];
  demo: boolean;
  /** בדמו בלבד: פרטי הכניסה של משתמשת הדמו, שממולאים מראש */
  demoLogin?: { email: string; password: string };
}

const FALLBACK: Branding = { name: 'הסמינר', shortName: 'הסמינר', fullName: 'הסמינר', samples: [], demo: false };

/** האם המערכת רצה במצב דמו. נקבע בטעינת המיתוג, ומשמש גם מחוץ להזרקה (interceptors) */
let demoMode = false;
export const isDemoMode = () => demoMode;

@Injectable({ providedIn: 'root' })
export class BrandingService {
  private readonly title = inject(Title);
  readonly branding = signal<Branding>(FALLBACK);

  name() { return this.branding().name; }
  shortName() { return this.branding().shortName; }
  fullName() { return this.branding().fullName; }
  isDemo() { return this.branding().demo; }

  async load(): Promise<void> {
    try {
      const response = await fetch('/api/branding', { credentials: 'include' });
      if (response.ok) this.branding.set({ ...FALLBACK, ...(await response.json()) });
    } catch { /* נשארים עם ברירת המחדל */ }
    demoMode = this.branding().demo;
    this.title.setTitle(this.branding().shortName);
  }
}
