import { CommonModule } from '@angular/common';
import { Component, HostListener, signal, inject } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { RouterLink } from '@angular/router';
import { BrandingService } from '../../services/branding.service';
import { BrandLogoComponent } from '../../components/brand-logo/brand-logo';

interface Feature {
  icon: string;
  title: string;
  text: string;
}

interface Screen {
  src: string;
  alt: string;
  caption: string;
}

interface ModuleGuide {
  id: string;
  title: string;
  link: string;
  summary: string;
  steps: string[];
  tone: 'teal' | 'violet' | 'amber';
}

@Component({
  selector: 'app-welcome',
  standalone: true,
  imports: [CommonModule, RouterLink, BrandLogoComponent],
  template: `
    <div class="welcome" dir="rtl">
      <header class="welcome-nav">
        <a routerLink="/welcome" class="welcome-brand">
          <app-brand-logo [size]="34" />
          <span class="welcome-sep" aria-hidden="true"></span>
          <span class="welcome-seminar">
            <img src="/logo.png" alt="" />
            <span>{{ brand.shortName() }}</span>
          </span>
        </a>
        <nav class="welcome-nav-links" aria-label="ניווט בדף">
          <a href="#features">מה במערכת</a>
          <a href="#guides">מדריכים</a>
          <a routerLink="/whats-new">מה חדש</a>
        </nav>
        <a routerLink="/login" class="welcome-cta-small">כניסה למערכת</a>
      </header>

      <section class="hero">
        <div class="hero-copy">
          <app-brand-logo class="hero-product" [size]="56" />
          <p class="eyebrow">מערכת ניהול לסמינר</p>
          <h1>כל הסמינר במקום אחד</h1>
          <p class="lead">
            תלמידות, מורות, מערכות שעות, ציוד, מבחנים ולוח שנה. הכל מחובר, והכל מתעדכן בזמן אמת.
          </p>
          <div class="hero-actions">
            <a routerLink="/login" class="btn-primary-lg">כניסה למערכת</a>
            <a href="#guides" class="btn-ghost-lg">איך מתחילים?</a>
          </div>
        </div>

        <div class="hero-visual" aria-hidden="true">
          <div class="mock-window">
            <div class="mock-bar"><span></span><span></span><span></span></div>
            <div class="mock-body">
              <div class="mock-side">
                <i class="on"></i><i></i><i></i><i></i><i></i>
              </div>
              <div class="mock-main">
                <div class="mock-stat-row">
                  <div class="mock-stat"><b>48</b><small>תלמידות פעילות</small></div>
                  <div class="mock-stat"><b>12</b><small>שיעורים היום</small></div>
                  <div class="mock-stat"><b>7</b><small>מבחנים השבוע</small></div>
                </div>
                <div class="mock-grid">
                  <span class="cell c1"></span><span class="cell c2"></span><span class="cell c3"></span>
                  <span class="cell c4"></span><span class="cell c5"></span><span class="cell c6"></span>
                  <span class="cell c7"></span><span class="cell c8"></span><span class="cell c9"></span>
                  <span class="cell c10"></span><span class="cell c11"></span><span class="cell c12"></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section class="section" id="features">
        <p class="eyebrow center">מה במערכת</p>
        <h2>כלים שחוסכים זמן בכל יום</h2>
        <div class="feature-grid">
          <article *ngFor="let f of features" class="feature-card">
            <div class="feature-icon" [innerHTML]="trust(f.icon)"></div>
            <h3>{{ f.title }}</h3>
            <p>{{ f.text }}</p>
          </article>
        </div>
      </section>

      <section class="section" id="screens">
        <p class="eyebrow center">מסכי המערכת</p>
        <h2>כך נראית המערכת מבפנים</h2>
        <p class="section-sub">נתוני דוגמה בלבד, ללא פרטים אמיתיים.</p>
        <div class="shot-grid">
          <figure *ngFor="let s of screens" class="shot" [hidden]="isMissing(s)">
            <img
              [src]="s.src"
              [alt]="s.alt"
              loading="lazy"
              (error)="markMissing(s)"
              role="button"
              tabindex="0"
              title="לחצי להגדלה"
              (click)="openScreen(s)"
              (keydown.enter)="openScreen(s)"
            />
            <figcaption>{{ s.caption }}</figcaption>
          </figure>
        </div>
        @if (activeScreen(); as s) {
          <div class="lightbox" role="dialog" aria-modal="true" [attr.aria-label]="s.caption" (click)="closeScreen()">
            <img [src]="s.src" [alt]="s.alt" (click)="$event.stopPropagation()" />
            <button type="button" class="lightbox-close" aria-label="סגירה" (click)="closeScreen()">✕</button>
          </div>
        }
      </section>

      <section class="section" id="samples">
        <p class="eyebrow center">קבצי דוגמה</p>
        <h2>כך נראים הקבצים שהמערכת מייצאת</h2>
        <p class="section-sub">הורידי דוגמה כדי לראות את הפורמט. הנתונים בדויים לגמרי, ואינם מתארים אף אדם אמיתי.</p>
        <div class="sample-grid">
          <a *ngFor="let f of visibleSamples()" class="sample-card" [href]="f.file" [attr.download]="f.name">
            <span class="sample-icon" aria-hidden="true" [innerHTML]="trust(f.icon)"></span>
            <span class="sample-body">
              <strong>{{ f.title }}</strong>
              <small>{{ f.text }}</small>
            </span>
            <span class="sample-cta">הורדה ↓</span>
          </a>
        </div>
      </section>

      <section class="section section-soft" id="guides">
        <p class="eyebrow center">מדריכים</p>
        <h2>איך עובדים עם כל מודול</h2>
        <p class="section-sub">שלושה צעדים לכל אחד מהמודולים המרכזיים. מדריך מלא עם צילומי מסך יתווסף בהמשך.</p>
        <div class="guide-grid">
          <article *ngFor="let g of guides" class="guide-card" [ngClass]="'tone-' + g.tone">
            <h3>{{ g.title }}</h3>
            <p class="guide-summary">{{ g.summary }}</p>
            <ol>
              <li *ngFor="let step of g.steps">{{ step }}</li>
            </ol>
            <a [routerLink]="g.link" class="guide-open">פתיחת מודול {{ g.title }} ←</a>
          </article>
        </div>
      </section>

      <section class="cta-band">
        <div>
          <h2>מוכנות להתחיל?</h2>
          <p>ההתחברות נעשית עם הפרטים שקיבלת מהמנהלת.</p>
        </div>
        <div class="cta-links">
          <a routerLink="/login" class="btn-primary-lg">כניסה למערכת</a>
          <a routerLink="/whats-new" class="btn-ghost-lg">מה חדש במערכת</a>
        </div>
      </section>

      <footer class="welcome-footer">
        <span>{{ brand.shortName() }} · כל הזכויות שמורות</span>
      </footer>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .welcome {
      min-height: 100vh;
      background: var(--bg, #f8fafc);
      color: var(--text, #1e293b);
      font-family: inherit;
    }
    a { color: inherit; }

    /* nav */
    .welcome-nav {
      position: sticky; top: 0; z-index: 10;
      display: flex; align-items: center; gap: 24px;
      padding: 14px clamp(16px, 4vw, 48px);
      background: rgba(255,255,255,0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border, #e2e8f0);
    }
    .welcome-brand { display: flex; align-items: center; gap: 10px; text-decoration: none; font-weight: 800; }
    .welcome-sep { width: 1px; height: 30px; background: var(--brand-border, #e5eaf1); }
    .welcome-seminar { display: inline-flex; align-items: center; gap: 8px; font-weight: 700; color: var(--brand-ink, #0f2b36); }
    .welcome-seminar img { height: 30px; width: auto; }
    .welcome-nav-links { display: flex; gap: 20px; margin-inline-start: auto; }
    .welcome-nav-links a { text-decoration: none; font-weight: 600; font-size: 0.92rem; color: var(--text-muted, #64748b); }
    .welcome-nav-links a:hover { color: var(--primary, #0B7F78); }
    .welcome-cta-small {
      text-decoration: none; font-weight: 700; font-size: 0.9rem;
      padding: 8px 18px; border-radius: 999px; color: #fff;
      background: var(--grad-primary, linear-gradient(135deg,#0B7F78,#0891b2));
    }

    /* hero */
    .hero {
      display: grid; grid-template-columns: 1fr 1fr; gap: 48px; align-items: center;
      max-width: 1180px; margin: 0 auto; padding: 72px clamp(16px, 4vw, 48px) 56px;
    }
    .hero-product { margin-bottom: 18px; }
    .eyebrow {
      font-size: 0.78rem; font-weight: 800; letter-spacing: 1px;
      text-transform: uppercase; color: var(--primary, #0B7F78); margin-bottom: 12px;
    }
    .eyebrow.center { text-align: center; }
    .hero h1 { font-size: clamp(2.1rem, 4.5vw, 3.4rem); line-height: 1.15; font-weight: 900; letter-spacing: -0.5px; }
    .lead { margin-top: 16px; font-size: 1.1rem; line-height: 1.7; color: var(--text-muted, #64748b); max-width: 520px; }
    .hero-actions, .cta-links { display: flex; gap: 12px; flex-wrap: wrap; margin-top: 28px; }
    .btn-primary-lg, .btn-ghost-lg {
      display: inline-flex; align-items: center; padding: 13px 26px; border-radius: 999px;
      font-weight: 800; font-size: 1rem; text-decoration: none; transition: transform .15s, box-shadow .15s;
    }
    .btn-primary-lg {
      color: #fff; background: var(--grad-primary, linear-gradient(135deg,#0B7F78,#0891b2));
      box-shadow: 0 8px 24px rgba(13,148,136,0.28);
    }
    .btn-primary-lg:hover { transform: translateY(-2px); box-shadow: 0 12px 30px rgba(13,148,136,0.36); }
    .btn-ghost-lg { color: var(--primary, #0B7F78); border: 1.5px solid var(--border, #e2e8f0); background: #fff; }
    .btn-ghost-lg:hover { border-color: var(--primary, #0B7F78); }

    /* mock window (CSS-only preview; replace with real screenshots later) */
    .mock-window {
      background: #fff; border-radius: 18px; border: 1px solid var(--border, #e2e8f0);
      box-shadow: 0 30px 60px rgba(15,23,42,0.14); overflow: hidden; transform: rotate(-1.5deg);
    }
    .mock-bar { display: flex; gap: 6px; padding: 12px 14px; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; }
    .mock-bar span { width: 10px; height: 10px; border-radius: 50%; background: #cbd5e1; }
    .mock-body { display: grid; grid-template-columns: 56px 1fr; min-height: 300px; }
    .mock-side { background: #0f766e; padding: 16px 12px; display: flex; flex-direction: column; gap: 12px; }
    .mock-side i { display: block; height: 26px; border-radius: 8px; background: rgba(255,255,255,0.22); }
    .mock-side i.on { background: #fff; }
    .mock-main { padding: 18px; display: flex; flex-direction: column; gap: 16px; }
    .mock-stat-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
    .mock-stat { background: #f0fdfa; border-radius: 12px; padding: 12px; }
    .mock-stat b { display: block; font-size: 1.4rem; color: #0f766e; }
    .mock-stat small { color: #64748b; font-size: 0.72rem; }
    .mock-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; flex: 1; }
    .cell { border-radius: 10px; background: #e2e8f0; min-height: 40px; }
    .cell.c2, .cell.c7 { background: #99f6e4; }
    .cell.c5, .cell.c11 { background: #5eead4; }
    .cell.c9 { background: #fde68a; }
    .cell.c4 { background: #c7d2fe; }

    /* sections */
    .section { max-width: 1180px; margin: 0 auto; padding: 64px clamp(16px, 4vw, 48px); }
    .section-soft { background: #fff; max-width: none; border-top: 1px solid var(--border, #e2e8f0); border-bottom: 1px solid var(--border, #e2e8f0); }
    .section-soft > * { max-width: 1180px; margin-inline: auto; }
    .section h2 { font-size: clamp(1.6rem, 3vw, 2.2rem); font-weight: 900; text-align: center; letter-spacing: -0.3px; }
    .section-sub { text-align: center; color: var(--text-muted, #64748b); margin: 10px auto 0; max-width: 620px; line-height: 1.6; }

    .feature-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 36px; }
    @media (max-width: 920px) { .feature-grid { grid-template-columns: repeat(2, 1fr); } }
    @media (max-width: 600px) { .feature-grid { grid-template-columns: 1fr; } }
    .feature-card {
      background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 18px; padding: 24px;
      box-shadow: 0 2px 8px rgba(15,23,42,0.05); transition: transform .2s, box-shadow .2s;
    }
    .feature-card:hover { transform: translateY(-3px); box-shadow: 0 12px 28px rgba(15,23,42,0.09); }
    .feature-icon {
      width: 46px; height: 46px; border-radius: 14px; display: grid; place-items: center;
      font-size: 1.3rem; background: var(--primary-light, #f0fdfa); margin-bottom: 14px;
    }
    .feature-card h3 { font-size: 1.05rem; font-weight: 800; margin-bottom: 6px; }
    .feature-card p { color: var(--text-muted, #64748b); line-height: 1.6; font-size: 0.93rem; }

    .guide-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 18px; margin-top: 36px; }
    .guide-card {
      border-radius: 18px; padding: 26px; background: #f8fafc; border: 1px solid var(--border, #e2e8f0);
      border-top: 4px solid var(--primary, #0B7F78);
    }
    .guide-card.tone-violet { border-top-color: #7c3aed; }
    .guide-card.tone-amber { border-top-color: #d97706; }
    .guide-card h3 { font-size: 1.2rem; font-weight: 900; }
    .guide-summary { margin: 6px 0 14px; color: var(--text-muted, #64748b); line-height: 1.6; font-size: 0.93rem; }
    .guide-card ol { padding-inline-start: 20px; display: grid; gap: 8px; }
    .guide-card li { line-height: 1.6; font-size: 0.95rem; }
    .guide-open { display: inline-block; margin-top: 16px; font-weight: 800; font-size: 0.9rem; color: var(--primary, #0B7F78); text-decoration: none; }
    .guide-open:hover { text-decoration: underline; }

    .sample-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; margin-top: 32px; }
    .sample-card {
      display: flex; align-items: center; gap: 14px; padding: 16px 18px; border-radius: 16px; text-decoration: none;
      background: #fff; border: 1px solid var(--border, #e2e8f0); box-shadow: 0 1px 4px rgba(15,23,42,0.05);
      transition: transform .15s, box-shadow .15s, border-color .15s;
    }
    .sample-card:hover { transform: translateY(-2px); box-shadow: 0 10px 24px rgba(15,23,42,0.09); border-color: var(--primary, #0B7F78); }
    .sample-card:focus-visible { outline: 3px solid var(--primary, #0B7F78); outline-offset: 2px; }
    .sample-icon { width: 42px; height: 42px; border-radius: 12px; display: grid; place-items: center; font-size: 1.2rem; background: var(--primary-light, #f0fdfa); flex-shrink: 0; }
    .sample-body { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
    .sample-body strong { font-size: 0.98rem; color: var(--text, #1e293b); }
    .sample-body small { font-size: 0.82rem; color: var(--text-muted, #64748b); line-height: 1.45; }
    .sample-cta { font-size: 0.82rem; font-weight: 800; color: var(--primary, #0B7F78); white-space: nowrap; }

    .shot-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 36px; }
    @media (max-width: 920px) { .shot-grid { grid-template-columns: 1fr; } }
    .shot { margin: 0; background: #fff; border: 1px solid var(--border, #e2e8f0); border-radius: 16px; overflow: hidden; box-shadow: 0 6px 18px rgba(15,23,42,0.08); }
    .shot img { display: block; width: 100%; height: auto; cursor: zoom-in; }
    .shot img:focus-visible { outline: 3px solid var(--primary, #0B7F78); outline-offset: 2px; }
    .lightbox {
      position: fixed; inset: 0; z-index: 1000; display: flex; align-items: center; justify-content: center;
      padding: 24px; background: rgba(15,23,42,0.85); cursor: zoom-out;
    }
    .lightbox img {
      max-width: min(1200px, 96vw); max-height: 92vh; width: auto; height: auto;
      border-radius: 12px; box-shadow: 0 20px 60px rgba(0,0,0,0.4); background: #fff; cursor: default;
    }
    .lightbox-close {
      position: absolute; top: 16px; inset-inline-end: 16px; width: 40px; height: 40px; border-radius: 50%;
      border: none; background: #fff; color: #0f172a; font-size: 1.1rem; font-weight: 700; cursor: pointer;
    }
    .shot figcaption { padding: 12px 16px; font-weight: 700; font-size: 0.92rem; color: var(--text, #1e293b); border-top: 1px solid var(--border, #e2e8f0); }

    .cta-band {
      max-width: 1100px; margin: 40px auto 64px; padding: 36px clamp(20px, 4vw, 48px); border-radius: 24px;
      background: var(--grad-primary, linear-gradient(135deg,#0B7F78,#0891b2)); color: #fff;
      display: flex; align-items: center; justify-content: space-between; gap: 24px; flex-wrap: wrap;
    }
    .cta-band h2 { font-size: 1.7rem; font-weight: 900; text-align: start; }
    .cta-band p { opacity: 0.9; margin-top: 4px; }
    .cta-band .btn-primary-lg { background: #fff; color: var(--primary-dark, #115e59); box-shadow: none; }
    .cta-band .btn-ghost-lg { background: transparent; color: #fff; border-color: rgba(255,255,255,0.5); }

    .welcome-footer { text-align: center; padding: 24px; font-size: 0.8rem; color: var(--text-muted, #64748b); border-top: 1px solid var(--border, #e2e8f0); }

    @media (max-width: 860px) {
      .hero { grid-template-columns: 1fr; padding-top: 44px; }
      .welcome-nav-links { display: none; }
      .welcome-nav { justify-content: space-between; }
      .welcome-nav .welcome-cta-small { margin-inline-start: auto; }
      .mock-window { transform: none; }
    }
  `],
})
export class WelcomeComponent {
  protected readonly brand = inject(BrandingService);
  private sanitizer = inject(DomSanitizer);
  // האייקונים הם SVG קבועים מהקוד (לא מקלט משתמש), לכן מותר להציג אותם כ-HTML
  trust(html: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  readonly activeScreen = signal<Screen | null>(null);
  /** צילומי מסך שלא קיימים בתיקיית המוסד, מוסתרים כדי שלא יופיעו תמונות שבורות */
  private readonly missingScreens = signal<string[]>([]);
  isMissing(s: Screen) { return this.missingScreens().includes(s.src); }
  markMissing(s: Screen) { this.missingScreens.update(list => list.includes(s.src) ? list : [...list, s.src]); }

  openScreen(screen: Screen): void {
    this.activeScreen.set(screen);
  }

  closeScreen(): void {
    this.activeScreen.set(null);
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closeScreen();
  }

  readonly features: Feature[] = [
    { icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>', title: 'מערכת שעות', text: 'שיעורים, סדרות שבועיות, שיבוץ חדרים וזיהוי התנגשויות בזמן אמת.' },
    { icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/></svg>', title: 'תלמידות', text: 'כרטיס מלא לכל תלמידה, דרישות חובה, נוכחות, תשלומים וחיפוש מתקדם.' },
    { icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M4 12h16M4 17h7"/><rect x="14" y="13" width="7" height="7" rx="1"/></svg>', title: 'ציוד והשאלות', text: 'השאלה וחזרה בברקוד, עמדת קיוסק לתלמידות ותחזוקה עם היסטוריית תקלות.' },
    { icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/></svg>', title: 'מבחנים', text: 'קודי מבחן, סריקה, הדפסה וסטטיסטיקה של התוצאות.' },
    { icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="3" y1="10" x2="21" y2="10"/></svg>', title: 'לוח שנה', text: 'אירועים לכל הסמינר, לשנתון או לכיתה, וחגי ישראל מתעדכנים אוטומטית.' },
    { icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>', title: 'הרשאות לפי תפקיד', text: 'כל משתמשת רואה רק את מה שמותר לה. רכזת מסלול רואה את המסלול שלה בלבד.' },
  ];

  readonly screens: Screen[] = [
    { src: '/landing/equipment.png', alt: 'מסך ציוד עם כרטיסי קטגוריות ומדדי סטטוס', caption: 'ציוד והשאלות' },
    { src: '/landing/schedule.png', alt: 'מסך מערכת שעות עם כפתורי ניווט', caption: 'מערכת שעות' },
    { src: '/landing/exams.png', alt: 'מסך מבחנים עם סיכום ציונים', caption: 'מבחנים וציונים' },
    { src: '/landing/attendance.png', alt: 'מסך נוכחות תלמידות עם סימון שבועי', caption: 'נוכחות' },
    { src: '/landing/students.png', alt: 'מסך טבלת תלמידות עם חיפוש וסינון', caption: 'תלמידות' },
    { src: '/landing/fees.png', alt: 'מסך תשלומי תלמידות לפי מסלול', caption: 'תשלומים' },
    { src: '/landing/approvals.png', alt: 'מסך בקשות אישור עם סטטוס', caption: 'אישורים' },
    { src: '/landing/print-sheets.png', alt: 'מסך הדפסת מערכות לכיתות ולמורות', caption: 'הדפסת מערכות' },
  ];

  /** רק קבצי הדוגמה שקיימים בתיקיית המיתוג של המוסד */
  visibleSamples() {
    const allowed = this.brand.branding().samples;
    return this.samples.filter(sample => allowed.includes(sample.key));
  }

  readonly samples: { key: string; icon: string; title: string; text: string; file: string; name: string }[] = [
    { key: 'exam', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/><rect x="9" y="3" width="6" height="4" rx="1"/><line x1="9" y1="12" x2="15" y2="12"/><line x1="9" y1="16" x2="13" y2="16"/></svg>', title: 'קודי מבחן', text: 'דף קודי מבחן לתלמידות, כמו שהמערכת מדפיסה.', file: '/samples/exam-sample.pdf', name: 'קודי-מבחן-לדוגמה.pdf' },
    { key: 'grades', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="6" y1="20" x2="6" y2="13"/><line x1="12" y1="20" x2="12" y2="8"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="3" y1="20" x2="21" y2="20"/></svg>', title: 'גליון ציונים', text: 'ציוני מבחנים ונוכחות לתלמידה, כמו שהמערכת מייצאת.', file: '/samples/grades-sample.pdf', name: 'גליון-ציונים-לדוגמה.pdf' },
    { key: 'loan', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2 3 2V2l-3 2-3-2-3 2-3-2-3 2z"/><line x1="8" y1="8" x2="16" y2="8"/><line x1="8" y1="12" x2="16" y2="12"/></svg>', title: 'אישור השאלה מהקיוסק', text: 'אישור השאלה לתלמידה עם פריטים וברקוד הזמנה.', file: '/samples/loan-sample.pdf', name: 'אישור-השאלה-לדוגמה.pdf' },
    { key: 'teacher', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="7" y1="14" x2="11" y2="14"/><line x1="7" y1="18" x2="14" y2="18"/></svg>', title: 'מערכת של מורה', text: 'שיעורים לפי יום, שעה וחדר.', file: '/samples/teacher-sample.pdf', name: 'מערכת-מורה-לדוגמה.pdf' },
    { key: 'attendance', icon: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><polyline points="16 11 18 13 22 9"/></svg>', title: 'דוח נוכחות', text: 'נוכחות, איחורים והיעדרויות לשיעור.', file: '/samples/attendance-sample.pdf', name: 'דוח-נוכחות-לדוגמה.pdf' },
  ];

  readonly guides: ModuleGuide[] = [
    {
      id: 'equipment',
      title: 'ציוד',
      link: '/equipment',
      tone: 'teal',
      summary: 'השאלה והחזרה של ציוד, מהמחשב או מעמדת הקיוסק.',
      steps: [
        'פותחים "ציוד" בתפריט ומחפשים את הפריט לפי שם או ברקוד.',
        'מוסיפים את הפריטים לסל ומשלימים את ההשאלה במסך ההשאלה.',
        'בהחזרה סורקים את הברקוד או בוחרים את ההשאלה מהרשימה, והפריט חוזר למלאי.',
      ],
    },
    {
      id: 'calendar',
      title: 'לוח שנה',
      link: '/calendar/equipment',
      tone: 'violet',
      summary: 'אירועים לסמינר, לשנתון או לכיתה, ותצוגה של השבוע.',
      steps: [
        'פותחים "לוח שנה" ובוחרים תצוגה: ציוד, אישי או מערכת.',
        'לוחצים על "אירוע חדש" וממלאים שם, תאריך וקטגוריה.',
        'לוחצים על אירוע בלוח כדי לראות את הפרטים שלו ולערוך אותו.',
      ],
    },
    {
      id: 'exams',
      title: 'מבחנים',
      link: '/exams',
      tone: 'amber',
      summary: 'יצירת מבחן, הדפסת קודים וסריקה של תוצאות.',
      steps: [
        'פותחים "מבחנים" ויוצרים מבחן חדש עם שם, מקצוע ותאריך.',
        'מדפיסים את המבחן לכיתה מתוך המסך של המבחן.',
        'סורקים את קוד המבחן של התלמידה ומזינים את הציון. הציון נשמר במערכת.',
      ],
    },
  ];
}
