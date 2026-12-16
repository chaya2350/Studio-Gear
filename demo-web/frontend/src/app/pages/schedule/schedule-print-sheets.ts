import { Component, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import {
  Grid, PrintLesson, PrintPeriod, PrintRoom, dayGrid, hasLessons, lessonsWithoutRoom, roomGrid, roomsInUse, teacherGrid,
} from './print-grids';

type View = 'teachers' | 'rooms' | 'day';

interface PrintData {
  week_start: string;
  week_end: string;
  days: { day: number; name: string; date: string }[];
  lessons: PrintLesson[];
  rooms: PrintRoom[];
  periods: PrintPeriod[];
  teachers: { id: number; name: string; email: string | null; subject: string | null }[];
  email_configured: boolean;
}

interface EmailResult {
  sent: { id: number; name: string; email: string }[];
  skipped: { id: number; name: string; reason: string }[];
  failed: { id: number; name: string; reason: string }[];
}

interface Sheet<C> { key: string; title: string; subtitle: string; grid: Grid<C>; }

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];

function todayIsrael(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function formatDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

@Component({
  selector: 'app-schedule-print-sheets',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<div class="page-header no-print">
  <div>
    <h1>הדפסת מערכות</h1>
    <p class="subtitle">מערכת אישית לכל מורה, מערכת לכל חדר וטבלה יומית של החדרים — לפי מפת החדרים</p>
  </div>
  <div class="header-actions">
    <a routerLink="/schedule" class="btn btn-secondary">חזרה למערכת השעות</a>
    <a routerLink="/schedule/rooms" class="btn btn-secondary">מפת חדרים</a>
  </div>
</div>

<div class="card controls no-print">
  <div class="view-tabs" role="tablist">
    <button type="button" role="tab" [class.active]="view() === 'teachers'" [attr.aria-selected]="view() === 'teachers'" (click)="setView('teachers')">👩‍🏫 לפי מורה</button>
    <button type="button" role="tab" [class.active]="view() === 'rooms'" [attr.aria-selected]="view() === 'rooms'" (click)="setView('rooms')">🚪 לפי חדר</button>
    <button type="button" role="tab" [class.active]="view() === 'day'" [attr.aria-selected]="view() === 'day'" (click)="setView('day')">📅 טבלה יומית</button>
  </div>

  <div class="control-row">
    <label class="form-group">
      <span>שבוע</span>
      <input type="date" [value]="week()" (change)="changeWeek($any($event.target).value)">
    </label>
    <span *ngIf="data() as d" class="week-range">{{ fmt(d.week_start) }} – {{ fmt(d.week_end) }}</span>

    <label *ngIf="view() === 'teachers'" class="form-group">
      <span>מורה</span>
      <select [ngModel]="teacherId()" (ngModelChange)="teacherId.set($event === null ? null : +$event)">
        <option [ngValue]="null">כל המורות ({{ teacherCount() }})</option>
        <option *ngFor="let t of data()?.teachers || []" [ngValue]="t.id">{{ t.name }}</option>
      </select>
    </label>

    <label *ngIf="view() === 'rooms'" class="form-group">
      <span>חדר</span>
      <select [ngModel]="roomNumber()" (ngModelChange)="roomNumber.set($event)">
        <option [ngValue]="null">כל החדרים בשימוש ({{ usedRooms().length }})</option>
        <option *ngFor="let r of usedRooms()" [ngValue]="r.number">{{ r.number }}{{ r.name ? ' · ' + r.name : '' }}</option>
      </select>
    </label>

    <label *ngIf="view() === 'day'" class="form-group">
      <span>יום</span>
      <select [ngModel]="day()" (ngModelChange)="day.set($event === null ? null : +$event)">
        <option [ngValue]="null">כל ימי השבוע</option>
        <option *ngFor="let name of dayNames; let i = index" [ngValue]="i">יום {{ name }}</option>
      </select>
    </label>

    <div class="actions">
      <button type="button" class="btn btn-primary" (click)="print()" [disabled]="!sheetCount()">🖨 הדפסה ({{ sheetCount() }} {{ sheetCount() === 1 ? 'דף' : 'דפים' }})</button>
      <button *ngIf="view() === 'teachers' && canEmail()" type="button" class="btn btn-secondary"
              (click)="sendEmails()" [disabled]="sending() || !teacherSheets().length || !data()?.email_configured"
              [title]="data()?.email_configured ? '' : 'שליחת מיילים לא הוגדרה בשרת'">
        <span *ngIf="sending()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!sending()">✉️ שליחה במייל {{ teacherId() === null ? 'לכל המורות' : 'למורה' }}</ng-container>
      </button>
    </div>
  </div>

  <p *ngIf="view() === 'teachers' && canEmail() && data() && !data()!.email_configured" class="hint">
    כדי לשלוח במייל צריך להגדיר בשרת חשבון מייל שולח (SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM). עד אז אפשר להדפיס.
  </p>

  <div *ngIf="error()" class="alert alert-error" role="alert">{{ error() }}</div>

  <div *ngIf="emailResult() as r" class="alert email-result" [class.alert-success]="!r.failed.length" [class.alert-warning]="r.failed.length" role="status">
    <strong>נשלחו {{ r.sent.length }} מיילים.</strong>
    <div *ngIf="r.skipped.length">לא נשלח ל־{{ r.skipped.length }}:
      <span *ngFor="let s of r.skipped; let last = last">{{ s.name }} ({{ s.reason }}){{ last ? '' : ', ' }}</span>
    </div>
    <div *ngIf="r.failed.length">נכשלו {{ r.failed.length }}:
      <span *ngFor="let s of r.failed; let last = last">{{ s.name }} ({{ s.reason }}){{ last ? '' : ', ' }}</span>
    </div>
  </div>

  <div *ngIf="missingRooms().length" class="alert alert-warning">
    ⚠️ {{ missingRooms().length }} שיעורים בשבוע זה בלי חדר — הם יופיעו במערכת המורה כ"חדר לא שובץ" ולא יופיעו בהדפסה לפי חדרים.
    <a routerLink="/schedule/rooms">לשיבוץ במפת החדרים</a>
  </div>
</div>

<div *ngIf="loading()" class="empty-state no-print" role="status"><span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span></div>
<div *ngIf="!loading() && data() && !sheetCount()" class="empty-state no-print">אין שיעורים להצגה בשבוע זה</div>

<!-- ── דפים ── -->
<ng-container *ngIf="view() === 'teachers'">
  <section *ngFor="let s of teacherSheets(); trackBy: trackSheet" class="sheet">
    <header class="sheet-head"><h2>{{ s.title }}</h2><span>{{ s.subtitle }}</span></header>
    <table class="grid">
      <thead><tr><th class="time-col">שעה</th><th *ngFor="let d of s.grid.columns">יום {{ dayNames[d] }}</th></tr></thead>
      <tbody>
        <tr *ngFor="let row of s.grid.rows; let ri = index">
          <th class="time-col"><b *ngIf="row.label">{{ row.label }}</b><span>{{ row.start }}{{ row.end ? '–' + row.end : '' }}</span></th>
          <td *ngFor="let cell of s.grid.cells[ri]">
            <div *ngFor="let l of cell" class="lesson">
              <strong>{{ l.group }}</strong>
              <span *ngIf="l.subject">{{ l.subject }}</span>
              <span class="room" [class.missing]="!l.room_number">{{ l.room_number ? 'חדר ' + l.room_number + roomSuffix(l.room_number) : 'חדר לא שובץ' }}</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</ng-container>

<ng-container *ngIf="view() === 'rooms'">
  <section *ngFor="let s of roomSheets(); trackBy: trackSheet" class="sheet">
    <header class="sheet-head"><h2>{{ s.title }}</h2><span>{{ s.subtitle }}</span></header>
    <table class="grid">
      <thead><tr><th class="time-col">שעה</th><th *ngFor="let d of s.grid.columns">יום {{ dayNames[d] }}</th></tr></thead>
      <tbody>
        <tr *ngFor="let row of s.grid.rows; let ri = index">
          <th class="time-col"><b *ngIf="row.label">{{ row.label }}</b><span>{{ row.start }}{{ row.end ? '–' + row.end : '' }}</span></th>
          <td *ngFor="let cell of s.grid.cells[ri]" [class.clash]="cell.length > 1">
            <div *ngFor="let l of cell" class="lesson">
              <strong>{{ l.group }}</strong>
              <span *ngIf="l.teacher_name">{{ l.teacher_name }}</span>
              <span *ngIf="l.subject" class="muted">{{ l.subject }}</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</ng-container>

<ng-container *ngIf="view() === 'day'">
  <section *ngFor="let s of daySheets(); trackBy: trackSheet" class="sheet">
    <header class="sheet-head"><h2>{{ s.title }}</h2><span>{{ s.subtitle }}</span></header>
    <table class="grid">
      <thead><tr><th class="time-col">שעה</th><th *ngFor="let r of s.grid.columns">{{ r.number }}<small *ngIf="r.name">{{ r.name }}</small></th></tr></thead>
      <tbody>
        <tr *ngFor="let row of s.grid.rows; let ri = index">
          <th class="time-col"><b *ngIf="row.label">{{ row.label }}</b><span>{{ row.start }}{{ row.end ? '–' + row.end : '' }}</span></th>
          <td *ngFor="let cell of s.grid.cells[ri]" [class.clash]="cell.length > 1">
            <div *ngFor="let l of cell" class="lesson">
              <strong>{{ l.group }}</strong>
              <span *ngIf="l.teacher_name">{{ l.teacher_name }}</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</ng-container>
  `,
  styles: [`
    .controls { margin-bottom: 18px; display: flex; flex-direction: column; gap: 12px; }
    .view-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
    .view-tabs button {
      font: inherit; padding: 8px 14px; border-radius: 999px; border: 1px solid var(--border);
      background: var(--surface-2); cursor: pointer; font-weight: 700; color: var(--text);
      &.active { background: var(--primary); border-color: var(--primary); color: #fff; }
    }
    .control-row { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
    .control-row .form-group { display: flex; flex-direction: column; gap: 4px; font-size: 0.82rem; margin: 0; }
    .week-range { font-size: 0.85rem; color: var(--text-muted); padding-bottom: 8px; direction: ltr; }
    .actions { display: flex; gap: 8px; margin-inline-start: auto; flex-wrap: wrap; }
    .hint { color: var(--text-muted); font-size: 0.82rem; margin: 0; }
    .email-result div { margin-top: 4px; font-size: 0.85rem; }
    .empty-state { text-align: center; color: var(--text-muted); padding: 40px 0; }

    .sheet { background: #fff; color: #0f172a; border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 18px; margin-bottom: 18px; }
    .sheet-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; margin-bottom: 10px; }
    .sheet-head h2 { margin: 0; font-size: 1.25rem; }
    .sheet-head span { color: #475569; font-size: 0.85rem; }
    .grid { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 0.82rem; }
    .grid th, .grid td { border: 1px solid #cbd5e1; padding: 5px 6px; vertical-align: top; text-align: right; }
    .grid thead th { background: #e2e8f0; text-align: center; }
    .grid thead th small { display: block; font-weight: 400; font-size: 0.7rem; color: #475569; }
    .grid .time-col { width: 86px; background: #f8fafc; font-weight: 400; }
    .grid .time-col b { display: block; font-size: 0.78rem; }
    .grid .time-col span { direction: ltr; display: block; color: #475569; font-size: 0.74rem; }
    .lesson { display: flex; flex-direction: column; gap: 1px; }
    .lesson + .lesson { margin-top: 4px; padding-top: 4px; border-top: 1px dashed #cbd5e1; }
    .lesson .room { font-weight: 700; color: #1d4ed8; }
    .lesson .room.missing { color: #b45309; }
    .lesson .muted { color: #64748b; }
    td.clash { background: #fef3c7; }

    @media print {
      .no-print { display: none !important; }
      .sheet { border: none; border-radius: 0; padding: 0; margin: 0; break-after: page; page-break-after: always; }
      .sheet:last-of-type { break-after: auto; page-break-after: auto; }
      .grid { font-size: 10.5pt; }
      .grid thead th, .grid .time-col, td.clash { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  `]
})
export class SchedulePrintSheetsComponent implements OnInit {
  readonly dayNames = DAY_NAMES;

  view = signal<View>('teachers');
  week = signal(todayIsrael());
  teacherId = signal<number | null>(null);
  roomNumber = signal<string | null>(null);
  day = signal<number | null>(null);

  data = signal<PrintData | null>(null);
  teacherCount = computed(() => this.data()?.teachers.length ?? 0);
  loading = signal(false);
  error = signal('');
  sending = signal(false);
  emailResult = signal<EmailResult | null>(null);

  private roomNames = computed(() => new Map((this.data()?.rooms || []).map(r => [r.number, r.name])));

  usedRooms = computed(() => {
    const d = this.data();
    return d ? roomsInUse(d.lessons, d.rooms) : [];
  });

  missingRooms = computed(() => lessonsWithoutRoom(this.data()?.lessons || []));

  teacherSheets = computed<Sheet<number>[]>(() => {
    const d = this.data();
    if (!d) return [];
    const chosen = this.teacherId();
    return d.teachers
      .filter(t => chosen === null || t.id === chosen)
      .map(t => ({
        key: `t${t.id}`,
        title: t.name,
        subtitle: `מערכת שבועית · ${this.fmt(d.week_start)}–${this.fmt(d.week_end)}`,
        grid: teacherGrid(d.lessons, t.id, d.periods),
      }))
      .filter(s => hasLessons(s.grid));
  });

  roomSheets = computed<Sheet<number>[]>(() => {
    const d = this.data();
    if (!d) return [];
    const chosen = this.roomNumber();
    return this.usedRooms()
      .filter(r => chosen === null || r.number === chosen)
      .map(r => ({
        key: `r${r.number}`,
        title: `חדר ${r.number}${r.name ? ' · ' + r.name : ''}`,
        subtitle: `מערכת שבועית · ${this.fmt(d.week_start)}–${this.fmt(d.week_end)}`,
        grid: roomGrid(d.lessons, r.number, d.periods),
      }));
  });

  daySheets = computed<Sheet<PrintRoom>[]>(() => {
    const d = this.data();
    if (!d) return [];
    const chosen = this.day();
    return d.days
      .filter(day => chosen === null || day.day === chosen)
      .map(day => ({
        key: `d${day.day}`,
        title: `יום ${day.name} · כל החדרים`,
        subtitle: this.fmt(day.date),
        grid: dayGrid(d.lessons, day.day, d.rooms, d.periods),
      }))
      .filter(s => s.grid.columns.length > 0);
  });

  sheetCount = computed(() => {
    switch (this.view()) {
      case 'teachers': return this.teacherSheets().length;
      case 'rooms': return this.roomSheets().length;
      default: return this.daySheets().length;
    }
  });

  constructor(private http: HttpClient, private route: ActivatedRoute, private router: Router, public auth: AuthService) {}

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const view = params.get('view');
    if (view === 'teachers' || view === 'rooms' || view === 'day') this.view.set(view);
    const teacher = Number(params.get('teacher'));
    if (Number.isSafeInteger(teacher) && teacher > 0) this.teacherId.set(teacher);
    const room = params.get('room');
    if (room) this.roomNumber.set(room);
    const week = params.get('week');
    if (week && /^\d{4}-\d{2}-\d{2}$/.test(week)) this.week.set(week);
    this.load();
  }

  canEmail(): boolean {
    return this.auth.hasPermission('schedule', 'create');
  }

  setView(view: View): void {
    this.view.set(view);
    this.emailResult.set(null);
  }

  changeWeek(value: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
    this.week.set(value);
    this.emailResult.set(null);
    this.load();
  }

  fmt(date: string): string { return formatDate(date); }

  roomSuffix(number: string): string {
    const name = this.roomNames().get(number);
    return name ? ` · ${name}` : '';
  }

  trackSheet = (_: number, s: { key: string }) => s.key;

  print(): void {
    window.print();
  }

  sendEmails(): void {
    const d = this.data();
    if (!d || this.sending()) return;
    const chosen = this.teacherId();
    const who = chosen === null ? `לכל ${this.teacherSheets().length} המורות שיש להן שיעורים` : `ל${d.teachers.find(t => t.id === chosen)?.name || 'מורה'}`;
    if (!confirm(`לשלוח את המערכת של שבוע ${this.fmt(d.week_start)} במייל ${who}?`)) return;
    this.sending.set(true);
    this.error.set('');
    this.emailResult.set(null);
    const body: { week: string; teacher_ids?: number[] } = { week: d.week_start };
    if (chosen !== null) body.teacher_ids = [chosen];
    this.http.post<EmailResult>('/api/schedule/email-teachers', body).subscribe({
      next: result => { this.emailResult.set(result); this.sending.set(false); },
      error: err => { this.error.set(err?.error?.error || 'שליחת המיילים נכשלה'); this.sending.set(false); },
    });
  }

  private load(): void {
    this.loading.set(true);
    this.error.set('');
    this.http.get<PrintData>(`/api/schedule/print-data?week=${encodeURIComponent(this.week())}`).subscribe({
      next: data => {
        this.data.set(data);
        this.loading.set(false);
        // אם המורה/החדר שנבחרו לא קיימים בשבוע הזה — חוזרים ל"הכול"
        const t = this.teacherId();
        if (t !== null && !data.teachers.some(x => x.id === t)) this.teacherId.set(null);
        const r = this.roomNumber();
        if (r !== null && !this.usedRooms().some(x => x.number === r)) this.roomNumber.set(null);
        this.router.navigate([], { queryParams: { week: data.week_start }, queryParamsHandling: 'merge', replaceUrl: true });
      },
      error: err => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'לא ניתן לטעון את המערכת');
      },
    });
  }
}
