import { Component, HostListener, OnDestroy, OnInit, signal } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';

// פרויקט דמו: חלון פרסום קטן שקופץ מדי כמה דקות ומזמין ליצור קשר
const FIRST_DELAY_MS = 90_000;
const INTERVAL_MS = 4 * 60_000;
const HIDDEN_ON = ['/demo-ended', '/kiosk'];

@Component({
  selector: 'app-demo-promo',
  template: `
    @if (showButton()) {
      <button type="button" class="contact-btn" (click)="show()" aria-label="יצירת קשר">יצירת קשר</button>
    }
    @if (open()) {
      <div class="promo-backdrop" (click)="close()"></div>
      <div class="promo" role="dialog" aria-modal="true" aria-labelledby="promo-title">
        <button type="button" class="promo-x" (click)="close()" aria-label="סגירה">✕</button>
        <img src="/MCP.png" alt="" class="promo-logo">
        <h2 id="promo-title">רוצים שגם הסמינר שלכם יתקתק?</h2>
        <p>פנו אלינו להתאמה מושלמת של המערכת לסמינר שלכם.</p>
        <a class="promo-mail" href="mailto:mcpsmartcode@gmail.com?subject=%D7%A4%D7%A0%D7%99%D7%99%D7%94%20%D7%91%D7%A2%D7%A7%D7%91%D7%95%D7%AA%20%D7%94%D7%93%D7%9E%D7%95" (click)="close()">mcpsmartcode&#64;gmail.com</a>
        <button type="button" class="promo-later" (click)="close()">אולי אחר כך</button>
      </div>
    }
  `,
  styles: [`
    .promo-backdrop { position: fixed; inset: 0; background: rgba(15,23,42,.35); z-index: 2000; animation: fade .2s ease; }
    .promo { position: fixed; z-index: 2001; inset-inline-start: 50%; top: 50%; transform: translate(50%, -50%); width: min(380px, calc(100vw - 32px));
      background: var(--surface, #fff); color: var(--text, #0f172a); border-radius: 18px; padding: 24px 22px 18px; text-align: center; direction: rtl;
      box-shadow: 0 24px 60px rgba(15,23,42,.3); animation: pop .25s ease; }
    .promo-x { position: absolute; top: 10px; inset-inline-end: 10px; width: 34px; height: 34px; border: 0; border-radius: 50%; background: var(--surface-2, #f1f5f9); color: var(--text-muted, #64748b); font-size: 1rem; cursor: pointer; }
    .promo-x:hover { background: #e2e8f0; }
    .promo-logo { height: 46px; margin-bottom: 6px; }
    h2 { margin: 4px 0 6px; font-size: 1.25rem; }
    p { margin: 0 0 14px; color: var(--text-muted, #64748b); font-size: .95rem; }
    .promo-mail { display: block; padding: 11px 14px; border-radius: 12px; background: linear-gradient(135deg, var(--primary, #0d9488), #0891b2); color: #fff; font-weight: 700; text-decoration: none; direction: ltr; }
    .promo-mail:hover { filter: brightness(1.05); }
    .promo-later { margin-top: 10px; border: 0; background: none; color: var(--text-muted, #64748b); font: inherit; font-size: .85rem; cursor: pointer; text-decoration: underline; }
    .contact-btn { position: fixed; bottom: 16px; inset-inline-start: 16px; z-index: 1500; border: 0; border-radius: 999px; padding: 10px 16px; background: linear-gradient(135deg, var(--primary, #0d9488), #0891b2); color: #fff; font: inherit; font-weight: 700; font-size: .85rem; cursor: pointer; box-shadow: 0 8px 20px rgba(13,148,136,.35); }
    .contact-btn:hover { filter: brightness(1.05); }
    @keyframes fade { from { opacity: 0; } }
    @keyframes pop { from { opacity: 0; scale: .94; } }
  `],
})
export class DemoPromoComponent implements OnInit, OnDestroy {
  open = signal(false);
  showButton = signal(false);
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sub?: Subscription;
  private path = '';

  constructor(private router: Router) {}

  ngOnInit() {
    this.path = this.router.url;
    this.showButton.set(!this.hidden());
    this.sub = this.router.events.pipe(filter(e => e instanceof NavigationEnd)).subscribe(e => {
      this.path = (e as NavigationEnd).urlAfterRedirects;
      this.showButton.set(!this.hidden());
      if (this.hidden()) this.open.set(false);
    });
    this.schedule(FIRST_DELAY_MS);
  }

  ngOnDestroy() {
    if (this.timer) clearTimeout(this.timer);
    this.sub?.unsubscribe();
  }

  @HostListener('document:keydown.escape')
  onEscape() {
    if (this.open()) this.close();
  }

  show() {
    this.open.set(true);
  }

  close() {
    this.open.set(false);
    this.schedule(INTERVAL_MS);
  }

  private hidden() {
    return HIDDEN_ON.some(p => this.path.startsWith(p));
  }

  private schedule(ms: number) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      // לא מפריעים כשהלשונית מוסתרת או במסכים שבהם החלון לא מתאים
      if (document.hidden || this.hidden()) return this.schedule(INTERVAL_MS);
      this.open.set(true);
    }, ms);
  }
}
