import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/**
 * יומן "מה חדש" שמוצג למשתמשות בתוך המערכת.
 * להוספת עדכון: מוסיפים רשומה חדשה לראש המערך. הרשומה החדשה תופיע ראשונה.
 */
export interface ReleaseNote {
  date: string;
  title: string;
  items: string[];
}

export const RELEASE_NOTES: ReleaseNote[] = [
  {
    date: 'דצמבר 2026',
    title: 'לוח רוחבי, חופשות ונוכחות',
    items: [
      'לוח רוחבי: כל מה שקורה בסמינר ביום נבחר במסך אחד, כולל פאנל "עכשיו".',
      'חופשה מאושרת לחתונה ולאירוסין: היעדרות בתקופה כזו לא נספרת באחוזי הנוכחות.',
      'מילוי שבועות ושכפול לשנה ממשיכים גם כשחדר תפוס, ומציגים אילו שיעורים נשארו בלי חדר.',
    ],
  },
  {
    date: 'נובמבר 2026',
    title: 'תשלומים ומועדפים',
    items: [
      'מסך תשלומי תלמידות לפרקטיקום, לסיורים ולחומרים, לצורך מעקב.',
      'מועדפים אישיים: כוכב בכרטיס תלמידה ובפריטי ציוד, ומסך מועדפים משלו.',
      'סדר שמות "משפחה פרטי" בכל המערכת.',
    ],
  },
];

@Component({
  selector: 'app-whats-new',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="whats-new">
      <header class="page-header-wn">
        <div>
          <p class="eyebrow">יומן שינויים</p>
          <h1>מה חדש במערכת</h1>
          <p class="sub">העדכונים האחרונים, מהחדש לישן.</p>
        </div>
        <a routerLink="/" class="back-link">חזרה לבית</a>
      </header>

      <ol class="timeline">
        <li *ngFor="let note of notes; let first = first" class="release" [class.release--latest]="first">
          <div class="release-dot" aria-hidden="true"></div>
          <article class="release-card">
            <div class="release-meta">
              <span class="release-date">{{ note.date }}</span>
              <span *ngIf="first" class="latest-badge">חדש</span>
            </div>
            <h2>{{ note.title }}</h2>
            <ul>
              <li *ngFor="let item of note.items">{{ item }}</li>
            </ul>
          </article>
        </li>
      </ol>
    </div>
  `,
  styles: [`
    .whats-new { max-width: 820px; margin: 0 auto; padding: 8px 4px 40px; }
    .page-header-wn { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 28px; flex-wrap: wrap; }
    .eyebrow { font-size: 0.75rem; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; color: var(--primary, #0d9488); }
    h1 { font-size: 1.9rem; font-weight: 900; margin-top: 4px; color: var(--text, #1e293b); }
    .sub { color: var(--text-muted, #64748b); margin-top: 4px; }
    .back-link { font-weight: 700; color: var(--primary, #0d9488); text-decoration: none; padding: 8px 14px; border-radius: 999px; border: 1.5px solid var(--border, #e2e8f0); }
    .back-link:hover { border-color: var(--primary, #0d9488); }

    .timeline { list-style: none; position: relative; padding-inline-start: 28px; }
    .timeline::before {
      content: ''; position: absolute; top: 8px; bottom: 8px; inset-inline-start: 7px; width: 2px;
      background: var(--border, #e2e8f0);
    }
    .release { position: relative; margin-bottom: 18px; }
    .release-dot {
      position: absolute; inset-inline-start: -28px; top: 22px; width: 16px; height: 16px; border-radius: 50%;
      background: var(--surface, #fff); border: 3px solid var(--border, #cbd5e1);
    }
    .release--latest .release-dot { border-color: var(--primary, #0d9488); background: var(--primary, #0d9488); box-shadow: 0 0 0 4px var(--primary-glow, rgba(13,148,136,0.14)); }
    .release-card {
      background: var(--surface, #fff); border: 1px solid var(--border, #e2e8f0); border-radius: 18px;
      padding: 20px 22px; box-shadow: var(--shadow-sm, 0 2px 8px rgba(15,23,42,0.06));
    }
    .release-meta { display: flex; align-items: center; gap: 10px; }
    .release-date { font-size: 0.8rem; font-weight: 700; color: var(--text-muted, #64748b); }
    .latest-badge { font-size: 0.7rem; font-weight: 800; padding: 2px 10px; border-radius: 999px; background: var(--primary-light, #f0fdfa); color: var(--primary, #0d9488); }
    .release-card h2 { font-size: 1.15rem; font-weight: 800; margin: 6px 0 10px; color: var(--text, #1e293b); }
    .release-card ul { padding-inline-start: 18px; display: grid; gap: 6px; }
    .release-card li { line-height: 1.6; color: var(--text, #334155); font-size: 0.95rem; }
  `],
})
export class WhatsNewComponent {
  readonly notes = RELEASE_NOTES;
}
