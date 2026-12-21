import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FeeCandidate, FeeDetail, FeesService } from '../../services/fees.service';
import { AuthService } from '../../services/auth.service';
import {
  FeeStatusFilter, FeeStudentRow, PAYMENT_METHOD_LABELS, PaymentMethod, STATUS_FILTER_LABELS, STATUS_LABELS,
  feeExportFileNameParts, filterFeeRows, formatShekels, summarizeRows, validatePaymentAmount,
} from '../../utils/fees';
import { buildExportFileName } from '../../utils/export-file-name';
import { nameMatches } from '../../utils/name-search';
import { openPaymentPopup, readPaymentFrameMessage, shouldUsePaymentPopup } from '../../utils/payment-message';
import { toStudyYear } from '../approvals/study-year';

function todayIsrael(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function formatDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

@Component({
  selector: 'app-fee-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<div *ngIf="loadError()" class="alert alert-error">{{ loadError() }}</div>

<ng-container *ngIf="fee() as f">
  <div class="page-header">
    <div>
      <a routerLink="/fees" class="back">→ כל התשלומים</a>
      <h1>{{ f.title }}</h1>
      <p class="subtitle">{{ money(f.amount) }} לתלמידה<span *ngIf="f.description"> · {{ f.description }}</span></p>
    </div>
    <div class="header-actions">
      <button *ngIf="auth.hasPermission('fees', 'edit')" class="btn btn-secondary" (click)="startEdit()">עריכה</button>
      <button *ngIf="auth.hasPermission('fees', 'delete')" class="btn btn-danger" (click)="deleteFee()">מחיקה</button>
    </div>
  </div>

  <div *ngIf="editing()" class="card edit-card">
    <div class="form-row">
      <label class="form-group grow"><span>שם התשלום</span><input [(ngModel)]="editTitle" maxlength="120"></label>
      <label class="form-group amount"><span>סכום (₪)</span><input type="number" min="1" step="0.01" [(ngModel)]="editAmount"></label>
    </div>
    <label class="form-group"><span>הערה</span><input [(ngModel)]="editDescription"></label>
    <p class="hint">שינוי הסכום חל על כל התלמידות ברשימה.</p>
    <p *ngIf="editError()" class="alert alert-error">{{ editError() }}</p>
    <div class="actions">
      <button class="btn btn-primary" (click)="saveEdit()">שמירה</button>
      <button class="btn btn-secondary" (click)="editing.set(false)">ביטול</button>
    </div>
  </div>

  <div class="stats">
    <div class="stat"><span>תלמידות</span><strong>{{ totals().count }}</strong></div>
    <div class="stat"><span>שילמו במלואו</span><strong>{{ totals().paidCount }}</strong></div>
    <div class="stat"><span>נגבה</span><strong>{{ money(totals().collected) }}</strong></div>
    <div class="stat open"><span>נותר לגבות</span><strong>{{ money(totals().outstanding) }}</strong></div>
  </div>

  <div class="card toolbar">
    <div class="tabs" role="tablist">
      <button *ngFor="let s of statusFilters" type="button" role="tab" [class.active]="status() === s" [attr.aria-selected]="status() === s" (click)="status.set(s)">
        {{ statusFilterLabels[s] }} <small>({{ countFor(s) }})</small>
      </button>
    </div>
    <input class="search" [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="חיפוש לפי שם או ת.ז.">
    <button class="btn btn-secondary" (click)="exportExcel()" [disabled]="exporting() || !rows().length">{{ exporting() ? 'מייצאת...' : 'ייצוא לאקסל' }}</button>
  </div>
  <p *ngIf="actionError()" class="alert alert-error">{{ actionError() }}</p>

  <div class="card table-card">
    <table>
      <thead>
        <tr><th>שם</th><th>ת.ז.</th><th>מסלול</th><th>סכום</th><th>שולם</th><th>יתרה</th><th>סטטוס</th><th></th></tr>
      </thead>
      <tbody>
        <ng-container *ngFor="let r of rows(); trackBy: trackRow">
          <tr [class.expanded]="expanded() === r.charge_id">
            <td><a *ngIf="r.id_number; else plainName" [routerLink]="['/students', r.id_number]">{{ r.name }}</a><ng-template #plainName>{{ r.name }}</ng-template></td>
            <td>{{ r.id_number }}</td>
            <td>{{ r.track }} {{ yearLabel(r.year) }}</td>
            <td>{{ money(r.amount) }}</td>
            <td>{{ money(r.paid) }}</td>
            <td [class.debt]="r.balance > 0">{{ money(r.balance) }}</td>
            <td><span [class]="'status ' + r.status">{{ statusLabels[r.status] }}</span></td>
            <td class="row-actions">
              <div class="actions-group">
                <button *ngIf="r.balance > 0 && auth.hasPermission('fees', 'create')" class="btn btn-primary btn-sm" (click)="openPayment(r)">רישום תשלום</button>
                <button *ngIf="r.balance > 0 && canPayByCard() && auth.hasPermission('fees', 'create')" class="btn btn-primary btn-sm" (click)="openCardPayment(r)">💳 שלם בכרטיס</button>
              </div>
              <button *ngIf="r.payments.length" class="btn btn-ghost btn-sm" (click)="toggleExpand(r)">
                {{ expanded() === r.charge_id ? 'הסתרה' : 'פירוט (' + r.payments.length + ')' }}
              </button>
              <button *ngIf="!r.payments.length && auth.hasPermission('fees', 'delete')" class="btn btn-ghost btn-sm" (click)="removeStudent(r)" title="הסרה מהתשלום">הסרה</button>
            </td>
          </tr>
          <tr *ngIf="expanded() === r.charge_id" class="history-row">
            <td colspan="8">
              <div *ngFor="let p of r.payments" class="history-item">
                <span>{{ fmt(p.paid_at) }}</span>
                <strong>{{ money(p.amount) }}</strong>
                <span>{{ p.method_label }}</span>
                <span class="muted">{{ p.note }}</span>
                <span class="muted" *ngIf="p.recorded_by">נרשם ע״י {{ p.recorded_by }}</span>
                <button *ngIf="auth.hasPermission('fees', 'delete')" class="btn btn-ghost btn-sm" (click)="deletePayment(r, p.id)">מחיקה</button>
              </div>
            </td>
          </tr>
        </ng-container>
        <tr *ngIf="!rows().length"><td colspan="8" class="muted center">אין תלמידות שמתאימות לסינון.</td></tr>
      </tbody>
    </table>
  </div>

  <div *ngIf="auth.hasPermission('fees', 'create')" class="card add-card">
    <label class="form-group">
      <span>הוספת תלמידה לתשלום</span>
      <input [(ngModel)]="addQuery" (input)="searchStudents()" placeholder="שם משפחה / שם פרטי / ת.ז." autocomplete="off">
    </label>
    <div *ngIf="addResults().length" class="suggestions">
      <button type="button" *ngFor="let s of addResults()" class="suggestion" (click)="addStudent(s)">
        <strong>{{ s.name }}</strong> <span>{{ s.id_number }} · {{ s.track }} {{ yearLabel(s.year || '') }}</span>
      </button>
    </div>
  </div>
</ng-container>

<!-- חלון רישום תשלום -->
<div *ngIf="paying() as r" class="overlay" role="dialog" aria-modal="true" aria-label="רישום תשלום" (keydown.escape)="paying.set(null)">
  <div class="dialog">
    <h3>רישום תשלום — {{ r.name }}</h3>
    <p class="muted">יתרה לתשלום: <strong>{{ money(r.balance) }}</strong> מתוך {{ money(r.amount) }}</p>
    <div class="form-row">
      <label class="form-group amount"><span>סכום (₪)</span><input type="number" min="0.01" step="0.01" [(ngModel)]="payAmount"></label>
      <label class="form-group"><span>אמצעי תשלום</span>
        <select [(ngModel)]="payMethod">
          <option *ngFor="let m of methods" [ngValue]="m">{{ methodLabels[m] }}</option>
        </select>
      </label>
      <label class="form-group"><span>תאריך</span><input type="date" [(ngModel)]="payDate" [max]="today"></label>
    </div>
    <label class="form-group"><span>הערה</span><input [(ngModel)]="payNote" maxlength="300" placeholder="מספר צ'ק, אסמכתא וכו'"></label>
    <p *ngIf="payError()" class="alert alert-error">{{ payError() }}</p>
    <div class="actions">
      <button class="btn btn-primary" (click)="savePayment(r)" [disabled]="savingPayment()">{{ savingPayment() ? 'שומרת...' : 'שמירה' }}</button>
      <button class="btn btn-secondary" (click)="paying.set(null)">ביטול</button>
    </div>
  </div>
</div>

<!-- חלון תשלום בכרטיס -->
<div *ngIf="cardPayment() as r" class="overlay" role="dialog" aria-modal="true" aria-label="תשלום בכרטיס" (keydown.escape)="cardPayment.set(null)">
  <div class="dialog">
    <h3>תשלום בכרטיס אשראי — {{ r.name }}</h3>
    <p class="muted">יתרה לתשלום: <strong>{{ money(r.balance) }}</strong> מתוך {{ money(r.amount) }}</p>
    <div *ngIf="!cardPaymentMethodId() && !cardPaymentSessionId()" class="form-row">
      <label class="form-group amount"><span>סכום (₪)</span><input type="number" min="0.01" step="0.01" [(ngModel)]="cardPayAmount" [disabled]="cardPaymentLoading()"></label>
    </div>
    <p *ngIf="cardPaymentLoading()" class="muted">⏳ טוען עמוד תשלום...</p>
    <p *ngIf="cardPaymentError()" class="alert alert-error">{{ cardPaymentError() }}</p>
    <div class="actions">
      <button *ngIf="!cardPaymentMethodId() && !cardPaymentLoading()" class="btn btn-primary" (click)="startCardPaymentSession(r)" [disabled]="!cardPayAmount || cardPayAmount <= 0">פתח עמוד תשלום</button>
      <button *ngIf="cardPaymentMethodId()" class="btn btn-primary" (click)="confirmCardPayment(r)" [disabled]="cardPaymentCharging()">{{ cardPaymentCharging() ? 'עובד...' : 'אשר וחייב' }}</button>
      <button class="btn btn-secondary" (click)="cardPayment.set(null)" [disabled]="cardPaymentLoading() || cardPaymentCharging()">ביטול</button>
    </div>
  </div>
</div>
`,
  styles: [`
    .back { color: var(--text-muted); text-decoration: none; font-size: .85rem; }
    .header-actions { display: flex; gap: 8px; }
    .edit-card { margin-bottom: 14px; }
    .form-row { display: flex; gap: 12px; flex-wrap: wrap; }
    .grow { flex: 1; min-width: 220px; }
    .amount { width: 160px; }
    .hint, .muted { color: var(--text-muted); font-size: .85rem; }
    .center { text-align: center; }
    .actions { display: flex; gap: 8px; margin-top: 10px; }
    .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 14px; }
    .stat { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 12px 16px; display: flex; flex-direction: column; gap: 4px; }
    .stat span { color: var(--text-muted); font-size: .82rem; }
    .stat strong { font-size: 1.3rem; }
    .stat.open strong { color: var(--danger); }
    .toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; margin-bottom: 12px; }
    .tabs { display: flex; gap: 4px; flex-wrap: wrap; }
    .tabs button { border: 1px solid var(--border); background: var(--surface); border-radius: 999px; padding: 6px 12px; cursor: pointer; font: inherit; font-size: .85rem; }
    .tabs button.active { background: var(--primary); color: #fff; border-color: var(--primary); }
    .search { flex: 1; min-width: 180px; }
    .table-card { overflow-x: auto; padding: 0; }
    table { width: 100%; }
    td.debt { color: var(--danger); font-weight: 700; }
    .status { display: inline-block; border-radius: 999px; padding: 2px 10px; font-size: .78rem; font-weight: 700; }
    .status.paid { background: #dcfce7; color: #15803d; }
    .status.partial { background: #fef3c7; color: #92400e; }
    .status.unpaid { background: #fee2e2; color: #b91c1c; }
    .row-actions { white-space: nowrap; display: flex; gap: 4px; flex-wrap: wrap; }
    .actions-group { display: flex; gap: 4px; }
    .history-row td { background: var(--surface-2); }
    .history-item { display: flex; gap: 14px; align-items: center; padding: 4px 0; font-size: .88rem; flex-wrap: wrap; }
    .add-card { margin-top: 14px; position: relative; max-width: 480px; }
    .suggestions { border: 1px solid var(--border); border-radius: var(--radius-sm); margin-top: 4px; }
    .suggestion { display: flex; justify-content: space-between; width: 100%; border: 0; background: none; padding: 8px 12px; cursor: pointer; font: inherit; text-align: right; }
    .suggestion:hover { background: var(--primary-light); }
    .suggestion span { color: var(--text-muted); font-size: .8rem; }
    .overlay { position: fixed; inset: 0; background: rgba(15,23,42,.5); z-index: 1000; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .dialog { background: var(--surface); border-radius: 16px; padding: 20px; width: min(560px, 100%); box-shadow: 0 20px 50px rgba(0,0,0,.25); }
    .dialog h3 { margin: 0 0 6px; }
  `],
})
export class FeeDetailComponent implements OnInit, OnDestroy {
  fee = signal<FeeDetail | null>(null);
  loadError = signal('');
  actionError = signal('');
  status = signal<FeeStatusFilter>('all');
  query = signal('');
  expanded = signal<number | null>(null);
  exporting = signal(false);

  editing = signal(false);
  editError = signal('');
  editTitle = '';
  editAmount: number | null = null;
  editDescription = '';

  paying = signal<FeeStudentRow | null>(null);
  savingPayment = signal(false);
  payError = signal('');
  payAmount: number | null = null;
  payMethod: PaymentMethod = 'cash';
  payDate = todayIsrael();
  payNote = '';
  today = todayIsrael();

  cardPayment = signal<FeeStudentRow | null>(null);
  cardPayAmount: number | null = null;
  cardPaymentMethodId = signal<number | null>(null);
  cardPaymentSessionId = signal<string | null>(null);
  cardPaymentLoading = signal(false);
  cardPaymentCharging = signal(false);
  cardPaymentError = signal('');
  paymentConfig = signal<{ provider: string; enabled: boolean; isTest: boolean } | null>(null);

  addQuery = '';
  addResults = signal<FeeCandidate[]>([]);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  readonly statusFilters: FeeStatusFilter[] = ['all', 'open', 'unpaid', 'partial', 'paid'];
  readonly statusFilterLabels = STATUS_FILTER_LABELS;
  readonly statusLabels = STATUS_LABELS;
  readonly methodLabels = PAYMENT_METHOD_LABELS;
  readonly methods: PaymentMethod[] = ['cash', 'credit'];

  rows = computed(() => filterFeeRows(this.fee()?.students || [], this.status(), this.query(), nameMatches));
  totals = computed(() => summarizeRows(this.fee()?.students || []));

  private feeId = 0;

  constructor(private route: ActivatedRoute, private router: Router, private feesApi: FeesService, public auth: AuthService) {}

  ngOnInit() {
    this.feeId = Number(this.route.snapshot.paramMap.get('id'));
    this.load();
    this.feesApi.getPaymentConfig().subscribe({
      next: config => this.paymentConfig.set(config),
      error: () => this.paymentConfig.set(null),
    });
  }

  ngOnDestroy() { clearTimeout(this.searchTimer); }

  load() {
    this.feesApi.get(this.feeId).subscribe({
      next: fee => { this.fee.set(fee); this.loadError.set(''); },
      error: e => this.loadError.set(e.error?.error || 'טעינת התשלום נכשלה'),
    });
  }

  money(value: number) { return formatShekels(value); }
  fmt(date: string) { return formatDate(date); }
  yearLabel(year: string) { return toStudyYear(year); }
  trackRow(_: number, r: FeeStudentRow) { return r.charge_id; }

  countFor(s: FeeStatusFilter) {
    return filterFeeRows(this.fee()?.students || [], s, '', nameMatches).length;
  }

  toggleExpand(r: FeeStudentRow) { this.expanded.set(this.expanded() === r.charge_id ? null : r.charge_id); }

  startEdit() {
    const f = this.fee();
    if (!f) return;
    this.editTitle = f.title;
    this.editAmount = f.amount;
    this.editDescription = f.description || '';
    this.editError.set('');
    this.editing.set(true);
  }

  saveEdit() {
    this.feesApi.update(this.feeId, { title: this.editTitle.trim(), amount: Number(this.editAmount), description: this.editDescription.trim() }).subscribe({
      next: () => { this.editing.set(false); this.load(); },
      error: e => this.editError.set(e.error?.error || 'השמירה נכשלה'),
    });
  }

  deleteFee() {
    const f = this.fee();
    if (!f || !confirm(`למחוק את התשלום "${f.title}"?`)) return;
    this.feesApi.remove(this.feeId).subscribe({
      next: () => this.router.navigate(['/fees']),
      error: e => this.actionError.set(e.error?.error || 'המחיקה נכשלה'),
    });
  }

  openPayment(r: FeeStudentRow) {
    this.payAmount = r.balance;
    this.payMethod = 'cash';
    this.payDate = todayIsrael();
    this.today = this.payDate;
    this.payNote = '';
    this.payError.set('');
    this.paying.set(r);
  }

  savePayment(r: FeeStudentRow) {
    const error = validatePaymentAmount(this.payAmount ?? '', r.balance);
    if (error) { this.payError.set(error); return; }
    if (this.payMethod === 'credit') {
      this.paying.set(null);
      this.openCardPayment(r);
      return;
    }
    this.savingPayment.set(true);
    this.feesApi.recordPayment(r.charge_id, { amount: Number(this.payAmount), method: this.payMethod, paid_at: this.payDate, note: this.payNote.trim() }).subscribe({
      next: () => { this.savingPayment.set(false); this.paying.set(null); this.load(); },
      error: e => { this.savingPayment.set(false); this.payError.set(e.error?.error || 'רישום התשלום נכשל'); },
    });
  }

  deletePayment(r: FeeStudentRow, paymentId: number) {
    if (!confirm(`למחוק את רישום התשלום של ${r.name}?`)) return;
    this.feesApi.deletePayment(paymentId).subscribe({
      next: () => this.load(),
      error: e => this.actionError.set(e.error?.error || 'המחיקה נכשלה'),
    });
  }

  removeStudent(r: FeeStudentRow) {
    if (!confirm(`להסיר את ${r.name} מהתשלום?`)) return;
    this.feesApi.removeStudent(this.feeId, r.student_id).subscribe({
      next: () => this.load(),
      error: e => this.actionError.set(e.error?.error || 'ההסרה נכשלה'),
    });
  }

  searchStudents() {
    clearTimeout(this.searchTimer);
    const q = this.addQuery.trim();
    if (q.length < 2) { this.addResults.set([]); return; }
    const existing = new Set((this.fee()?.students || []).map(s => s.student_id));
    this.searchTimer = setTimeout(() => this.feesApi.searchStudents(q).subscribe({
      next: list => this.addResults.set(list.filter(s => !existing.has(s.id))),
      error: () => this.addResults.set([]),
    }), 250);
  }

  addStudent(s: FeeCandidate) {
    this.feesApi.addStudents(this.feeId, [s.id]).subscribe({
      next: () => { this.addQuery = ''; this.addResults.set([]); this.load(); },
      error: e => this.actionError.set(e.error?.error || 'ההוספה נכשלה'),
    });
  }

  canPayByCard() {
    return this.paymentConfig()?.enabled;
  }

  openCardPayment(r: FeeStudentRow) {
    this.cardPayAmount = r.balance;
    this.cardPaymentMethodId.set(null);
    this.cardPaymentSessionId.set(null);
    this.cardPaymentLoading.set(false);
    this.cardPaymentCharging.set(false);
    this.cardPaymentError.set('');
    this.cardPayment.set(r);
  }

  startCardPaymentSession(r: FeeStudentRow) {
    if (!this.cardPayAmount || this.cardPayAmount <= 0) return;
    this.cardPaymentLoading.set(true);
    this.cardPaymentError.set('');
    const amount = this.cardPayAmount;
    // פתרון זמני ל-localhost: את החלון הקופץ פותחים כבר עכשיו, בתוך הלחיצה, אחרת הדפדפן חוסם אותו
    const popup = shouldUsePaymentPopup('https://payment.invalid') ? openPaymentPopup('about:blank') : null;
    this.feesApi.startCardPaymentSession(r.charge_id, { publicBaseUrl: window.location.origin }).subscribe({
      next: (result: any) => {
        this.cardPaymentSessionId.set(result.sessionId);
        if (popup && !popup.closed) {
          this.watchPaymentPopup(popup, r, result.sessionId, amount);
          popup.location.href = result.url;
          popup.focus();
          return;
        }
        const iframe = document.createElement('iframe');
        iframe.src = result.url;
        iframe.style.width = '100%';
        iframe.style.height = '600px';
        iframe.style.border = 'none';
        const dialog = document.querySelector('.dialog');
        if (dialog) {
          const container = dialog.querySelector('.actions') as HTMLElement;
          if (container) {
            container.parentElement?.insertBefore(iframe, container);
          }
        }
        window.addEventListener('message', (event: any) => {
          if (event.data?.type === 'studio-payment' && event.data?.sessionId === result.sessionId) {
            this.cardPaymentLoading.set(false);
            if (event.data?.status === 'returned') {
              this.confirmCardPaymentSession(r, result.sessionId, amount);
            } else {
              this.cardPaymentError.set('פעולת התשלום בוטלה');
              iframe.remove();
            }
          }
        }, { once: true });
      },
      error: e => {
        popup?.close();
        this.cardPaymentLoading.set(false);
        this.cardPaymentError.set(e.error?.error || 'פתיחת עמוד התשלום נכשלה');
      },
    });
  }

  /** מאזין לתוצאה מהחלון הקופץ; אם הקשר לחלון אבד — כשהוא נסגר בודקים בשרת אם הכרטיס נשמר */
  private watchPaymentPopup(popup: Window, r: FeeStudentRow, sessionId: string, amount: number) {
    let done = false;
    const finish = () => { done = true; clearInterval(timer); window.removeEventListener('message', onMessage); };
    const onMessage = (event: MessageEvent) => {
      const status = readPaymentFrameMessage(event.data, event.origin, { origin: window.location.origin, sessionId });
      if (!status || done) return;
      finish();
      if (status === 'returned') this.confirmCardPaymentSession(r, sessionId, amount);
      else {
        this.cardPaymentLoading.set(false);
        this.cardPaymentSessionId.set(null);
        this.cardPaymentError.set('פעולת התשלום בוטלה');
      }
    };
    const timer = setInterval(() => {
      if (!popup.closed || done) return;
      finish();
      if (this.cardPayment()) this.confirmCardPaymentSession(r, sessionId, amount);
    }, 700);
    window.addEventListener('message', onMessage);
  }

  confirmCardPaymentSession(r: FeeStudentRow, sessionId: string, amount: number) {
    this.cardPaymentLoading.set(true);
    this.feesApi.confirmCardPaymentSession(r.charge_id, sessionId).subscribe({
      next: (result: any) => {
        this.cardPaymentLoading.set(false);
        this.cardPaymentMethodId.set(result.paymentMethodId);
        this.confirmCardPayment(r);
      },
      error: e => {
        this.cardPaymentLoading.set(false);
        this.cardPaymentError.set(e.error?.error || 'אימות הכרטיס נכשל');
      },
    });
  }

  confirmCardPayment(r: FeeStudentRow) {
    if (!this.cardPayAmount || !this.cardPaymentMethodId()) return;
    this.cardPaymentCharging.set(true);
    this.cardPaymentError.set('');
    this.feesApi.chargeCardPayment(r.charge_id, { amount: this.cardPayAmount, paymentMethodId: this.cardPaymentMethodId() }).subscribe({
      next: (result: any) => {
        this.cardPaymentCharging.set(false);
        if (result.ok) {
          this.cardPayment.set(null);
          this.load();
        } else {
          this.cardPaymentError.set(result.message || 'החיוב נדחה');
        }
      },
      error: e => {
        this.cardPaymentCharging.set(false);
        this.cardPaymentError.set(e.error?.error || 'החיוב נכשל');
      },
    });
  }

  async exportExcel() {
    const f = this.fee();
    if (!f) return;
    this.exporting.set(true);
    try {
      const { default: ExcelJS } = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('תשלום', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
      const headers = ['שם', 'ת.ז.', 'מסלול', 'שנה', 'טלפון', 'סכום', 'שולם', 'יתרה', 'סטטוס', 'פירוט תשלומים'];
      sheet.columns = [26, 14, 18, 10, 14, 10, 10, 10, 12, 50].map(width => ({ width }));
      sheet.addRow(headers);
      sheet.getRow(1).font = { bold: true };
      sheet.autoFilter = { from: 'A1', to: `${sheet.getColumn(headers.length).letter}1` };
      sheet.getColumn(2).numFmt = '@';
      sheet.getColumn(5).numFmt = '@';
      for (const r of this.rows()) {
        const details = r.payments.map(p => `${formatDate(p.paid_at)} ${p.amount}₪ ${p.method_label}${p.note ? ' (' + p.note + ')' : ''}`).join('; ');
        const row = sheet.addRow([r.name, r.id_number, r.track, toStudyYear(r.year), r.phone, r.amount, r.paid, r.balance, STATUS_LABELS[r.status], details]);
        row.eachCell(cell => { cell.alignment = { horizontal: 'right', vertical: 'middle' }; });
      }
      const buffer = await workbook.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = buildExportFileName(feeExportFileNameParts(f.title, this.status(), this.query()), 'xlsx', 'תשלום');
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      console.error('Fee Excel export failed:', error);
      this.actionError.set('ייצוא הקובץ נכשל. נסי שוב.');
    } finally {
      this.exporting.set(false);
    }
  }
}
