import { Injectable, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';

/** מיתוג המוסד, כפי שהשרת מגדיר אותו (תיקיית seminars/ בשרת) */
export interface Branding {
  name: string;
  shortName: string;
  fullName: string;
  samples: string[];
  /** הודעה מעל טופס הכניסה (קוד ייחודי לסמינר בשרת יכול להוסיף) */
  loginHint?: string;
  /** פרטי כניסה שממולאים מראש, למשל בדמו */
  loginPrefill?: { email: string; password: string };
}

const FALLBACK: Branding = { name: 'הסמינר', shortName: 'הסמינר', fullName: 'הסמינר', samples: [] };

@Injectable({ providedIn: 'root' })
export class BrandingService {
  private readonly title = inject(Title);
  readonly branding = signal<Branding>(FALLBACK);

  name() { return this.branding().name; }
  shortName() { return this.branding().shortName; }
  fullName() { return this.branding().fullName; }

  async load(): Promise<void> {
    try {
      const response = await fetch('/api/branding', { credentials: 'include' });
      if (response.ok) this.branding.set({ ...FALLBACK, ...(await response.json()) });
    } catch { /* נשארים עם ברירת המחדל */ }
    this.title.setTitle(this.branding().shortName);
  }
}
