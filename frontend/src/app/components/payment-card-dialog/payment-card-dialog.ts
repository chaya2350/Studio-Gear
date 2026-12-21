import { Component, EventEmitter, Input, OnDestroy, OnInit, Output, signal } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { ApiService, SavedPaymentCard } from '../../services/api.service';
import { openPaymentPopup, readPaymentFrameMessage, shouldUsePaymentPopup } from '../../utils/payment-message';

/**
 * חלון לשמירת כרטיס אשראי בעמוד התשלום המאובטח של חברת האשראי (בתוך iframe).
 * מספר הכרטיס וה-CVV מוקלדים רק בעמוד של חברת האשראי — המערכת מקבלת טוקן ו-4 ספרות אחרונות.
 */
@Component({
  selector: 'app-payment-card-dialog',
  template: `
    <div class="overlay" role="dialog" aria-modal="true" aria-label="שמירת כרטיס אשראי" (keydown.escape)="cancel()">
      <div class="dialog">
        <div class="dialog-head">
          <div>
            <strong>{{ title }}</strong>
            @if (isTest()) { <span class="test-tag">מצב בדיקה — אין חיוב אמיתי</span> }
          </div>
          <button type="button" class="cancel-btn" (click)="cancel()" [disabled]="state() === 'verifying'">✕ ביטול</button>
        </div>
        @if (hint) { <p class="hint">{{ hint }}</p> }

        @if (frameUrl(); as url) {
          @if (state() !== 'verifying') {
            <iframe [src]="url" title="עמוד תשלום מאובטח" allow="payment"></iframe>
          }
        }
        @if (popupUrl() && state() === 'open') {
          <div class="popup-box">
            @if (popupOpen()) {
              <p>עמוד התשלום פתוח בחלון נפרד. השלימי שם את פרטי הכרטיס — החלון ייסגר לבד בסיום.</p>
              <button type="button" class="btn" (click)="openPopup()">החלון לא מופיע? לפתוח שוב</button>
            } @else {
              <p>עמוד התשלום המאובטח ייפתח בחלון נפרד.</p>
              <button type="button" class="btn btn-primary" (click)="openPopup()">פתיחת עמוד התשלום</button>
            }
          </div>
        }
        @if (state() === 'loading' || state() === 'verifying') {
          <div class="status" role="status">
            <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
            {{ state() === 'verifying' ? 'מאמתת את הכרטיס מול חברת האשראי...' : 'פותחת עמוד תשלום מאובטח...' }}
          </div>
        }
        @if (error()) {
          <p class="alert alert-error">{{ error() }}</p>
          <button type="button" class="btn btn-primary" (click)="start()">לנסות שוב</button>
        }
      </div>
    </div>
  `,
  styles: [`
    .overlay { position: fixed; inset: 0; background: rgba(15,23,42,.55); z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .dialog { background: var(--surface, #fff); border-radius: 16px; width: min(560px, 100%); max-height: 92vh; overflow: auto; padding: 18px; display: flex; flex-direction: column; box-shadow: 0 20px 50px rgba(0,0,0,.25); direction: rtl; }
    .dialog-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 8px; }
    .dialog-head strong { font-size: 1.05rem; }
    .test-tag { display: inline-block; margin-inline-start: 8px; background: #fef3c7; color: #92400e; border-radius: 999px; padding: 2px 10px; font-size: .75rem; font-weight: 700; }
    .cancel-btn { border: 1px solid var(--border, #cbd5e1); background: var(--surface, #fff); color: var(--text, #0f172a); border-radius: 10px; padding: 8px 16px; font: inherit; font-weight: 600; cursor: pointer; white-space: nowrap; flex: none; }
    .cancel-btn:disabled { opacity: .5; cursor: default; }
    .cancel-btn:hover { background: var(--surface-2, #f1f5f9); }
    .hint { margin: 0 0 10px; color: var(--text-muted, #64748b); font-size: .875rem; }
    iframe { flex: 0 1 520px; width: 100%; height: 520px; min-height: 260px; border: 1px solid var(--border, #e2e8f0); border-radius: 12px; background: #fff; }
    .popup-box { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; padding: 12px 4px; }
    .popup-box p { margin: 0; }
    .status { display: flex; align-items: center; gap: 10px; padding: 18px 4px; color: var(--text-muted, #64748b); }
  `],
})
export class PaymentCardDialogComponent implements OnInit, OnDestroy {
  @Input() title = 'שמירת כרטיס אשראי';
  @Input() hint = 'הכרטיס נשמר אצל חברת האשראי ולא יחויב עכשיו. החיוב יתבצע רק בהחזרה, לפי הסכום בפועל.';
  @Output() saved = new EventEmitter<SavedPaymentCard>();
  @Output() cancelled = new EventEmitter<void>();

  frameUrl = signal<SafeResourceUrl | null>(null);
  popupUrl = signal<string | null>(null);
  popupOpen = signal(false);
  state = signal<'loading' | 'open' | 'verifying' | 'error'>('loading');
  error = signal('');
  isTest = signal(false);

  private session: { sessionId: string; origin: string } | null = null;
  private popup: Window | null = null;
  private popupWatch: ReturnType<typeof setInterval> | null = null;
  private readonly onMessage = (event: MessageEvent) => this.handleMessage(event);

  constructor(private api: ApiService, private sanitizer: DomSanitizer) {}

  ngOnInit() {
    window.addEventListener('message', this.onMessage);
    this.start();
  }

  ngOnDestroy() {
    window.removeEventListener('message', this.onMessage);
    this.closePopup();
  }

  openPopup() {
    const url = this.popupUrl();
    if (!url) return;
    this.popup = openPaymentPopup(url);
    if (!this.popup) return this.fail('הדפדפן חסם את החלון הקופץ. יש לאפשר חלונות קופצים לאתר ולנסות שוב.');
    this.popup.focus();
    this.popupOpen.set(true);
    this.stopPopupWatch();
    // גיבוי: אם הקשר לחלון אבד בדרך (window.opener), כשהחלון נסגר בודקים בשרת אם הכרטיס נשמר
    this.popupWatch = setInterval(() => {
      if (!this.popup?.closed) return;
      this.stopPopupWatch();
      this.popup = null;
      if (this.state() === 'open') this.confirm();
    }, 700);
  }

  start() {
    this.error.set('');
    this.frameUrl.set(null);
    this.popupUrl.set(null);
    this.popupOpen.set(false);
    this.closePopup();
    this.session = null;
    this.state.set('loading');
    this.api.createPaymentSession().subscribe({
      next: (res) => {
        let url: URL;
        try { url = new URL(res.url, window.location.origin); } catch { return this.fail('כתובת עמוד התשלום אינה תקינה'); }
        // עמוד אמיתי חייב להיות מוצפן; בעמוד בדיקה מותר גם השרת המקומי
        if (url.protocol !== 'https:' && !(res.isTest && url.protocol === 'http:')) return this.fail('עמוד התשלום אינו מאובטח (https)');
        this.session = { sessionId: res.sessionId, origin: res.returnOrigin };
        this.isTest.set(res.isTest);
        if (shouldUsePaymentPopup(url.toString())) this.popupUrl.set(url.toString());
        else this.frameUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(url.toString()));
        this.state.set('open');
      },
      error: (e) => this.fail(e.error?.error || 'לא ניתן לפתוח את עמוד התשלום'),
    });
  }

  cancel() {
    if (this.state() === 'verifying') return;
    this.closePopup();
    this.cancelled.emit();
  }

  private handleMessage(event: MessageEvent) {
    if (!this.session) return;
    const status = readPaymentFrameMessage(event.data, event.origin, { origin: this.session.origin, sessionId: this.session.sessionId });
    if (!status) return;
    this.stopPopupWatch();
    if (status === 'cancelled') { this.closePopup(); return this.cancelled.emit(); }
    this.confirm();
  }

  private confirm() {
    if (!this.session || this.state() === 'verifying') return;
    this.state.set('verifying');
    this.api.confirmPaymentSession(this.session.sessionId).subscribe({
      next: (card) => this.saved.emit(card),
      error: (e) => this.fail(e.error?.error || 'שמירת הכרטיס נכשלה'),
    });
  }

  private stopPopupWatch() {
    if (this.popupWatch) clearInterval(this.popupWatch);
    this.popupWatch = null;
  }

  private closePopup() {
    this.stopPopupWatch();
    if (this.popup && !this.popup.closed) this.popup.close();
    this.popup = null;
  }

  private fail(message: string) {
    this.frameUrl.set(null);
    this.popupUrl.set(null);
    this.closePopup();
    this.state.set('error');
    this.error.set(message);
  }
}
