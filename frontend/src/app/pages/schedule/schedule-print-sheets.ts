import { Component, OnInit, computed, signal, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import {
  Grid, PrintLesson, PrintPeriod, PrintRoom, dayGrid, hasLessons, lessonsWithoutRoom, roomGrid, roomsInUse, teacherGrid,
} from './print-grids';
import { BrandingService } from '../../services/branding.service';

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

interface Sheet<C> { key: string; title: string; subtitle: string; kicker: string; grid: Grid<C>; count: number; }

const DAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];

function todayIsrael(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function formatDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${d}/${m}/${y}`;
}

function shortDate(date: string): string {
  const [, m, d] = date.split('-');
  return `${Number(d)}.${Number(m)}`;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function countLessons(grid: Grid<unknown>): number {
  return grid.cells.reduce((sum, row) => sum + row.reduce((s, cell) => s + cell.length, 0), 0);
}

@Component({
  selector: 'app-schedule-print-sheets',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<div class="page-header no-print">
  <div>
    <h1>הדפסת מערכות</h1>
    <p class="subtitle">מערכת אישית לכל מורה, לכל חדר, וטבלה יומית של כל החדרים</p>
  </div>
  <div class="header-actions">
    <a routerLink="/schedule" class="btn btn-secondary">מערכת השעות</a>
    <a routerLink="/schedule/rooms" class="btn btn-secondary">מפת חדרים</a>
  </div>
</div>

<div class="toolbar card no-print">
  <div class="toolbar-top">
    <div class="segmented" role="tablist" aria-label="סוג הדפסה">
      <button type="button" role="tab" [class.active]="view() === 'teachers'" [attr.aria-selected]="view() === 'teachers'" (click)="setView('teachers')">לפי מורה</button>
      <button type="button" role="tab" [class.active]="view() === 'rooms'" [attr.aria-selected]="view() === 'rooms'" (click)="setView('rooms')">לפי חדר</button>
      <button type="button" role="tab" [class.active]="view() === 'day'" [attr.aria-selected]="view() === 'day'" (click)="setView('day')">טבלה יומית</button>
    </div>

    <div class="week-nav" *ngIf="data() as d">
      <button type="button" class="icon-btn" (click)="shiftWeek(-7)" aria-label="שבוע קודם" title="שבוע קודם">›</button>
      <label class="week-label">
        <span class="week-range">{{ fmt(d.week_start) }} – {{ fmt(d.week_end) }}</span>
        <input type="date" [value]="week()" (change)="changeWeek($any($event.target).value)" aria-label="בחירת שבוע">
      </label>
      <button type="button" class="icon-btn" (click)="shiftWeek(7)" aria-label="שבוע הבא" title="שבוע הבא">‹</button>
      <button type="button" class="link-btn" (click)="changeWeek(today)">השבוע</button>
    </div>
  </div>

  <div class="toolbar-bottom">
    <label *ngIf="view() === 'teachers'" class="filter">
      <span>מורה</span>
      <select [ngModel]="teacherId()" (ngModelChange)="teacherId.set($event === null ? null : +$event)">
        <option [ngValue]="null">כל המורות ({{ teacherSheets().length }})</option>
        <option *ngFor="let t of data()?.teachers || []" [ngValue]="t.id">{{ t.name }}</option>
      </select>
    </label>

    <label *ngIf="view() === 'rooms'" class="filter">
      <span>חדר</span>
      <select [ngModel]="roomNumber()" (ngModelChange)="roomNumber.set($event)">
        <option [ngValue]="null">כל החדרים בשימוש ({{ usedRooms().length }})</option>
        <option *ngFor="let r of usedRooms()" [ngValue]="r.number">{{ r.number }}{{ r.name ? ' · ' + r.name : '' }}</option>
      </select>
    </label>

    <label *ngIf="view() === 'day'" class="filter">
      <span>יום</span>
      <select [ngModel]="day()" (ngModelChange)="day.set($event === null ? null : +$event)">
        <option [ngValue]="null">כל ימי השבוע</option>
        <option *ngFor="let name of dayNames; let i = index" [ngValue]="i">יום {{ name }}</option>
      </select>
    </label>

    <div class="actions">
      <button *ngIf="view() === 'teachers' && canEmail()" type="button" class="btn btn-secondary"
              (click)="sendEmails()" [disabled]="sending() || !teacherSheets().length || !data()?.email_configured"
              [title]="data()?.email_configured ? '' : 'שליחת מיילים עדיין לא הוגדרה בשרת'">
        <span *ngIf="sending()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!sending()">שליחה במייל {{ teacherId() === null ? 'לכל המורות' : 'למורה' }}</ng-container>
      </button>
      <button type="button" class="btn btn-primary" (click)="print()" [disabled]="!sheetCount()">
        הדפסה · {{ sheetCount() }} {{ sheetCount() === 1 ? 'דף' : 'דפים' }}
      </button>
    </div>
  </div>

  <p *ngIf="view() === 'teachers' && canEmail() && data() && !data()!.email_configured" class="hint">
    שליחה במייל תהיה זמינה אחרי שיוגדר בשרת חשבון מייל שולח. בינתיים אפשר להדפיס.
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
    {{ missingRooms().length }} שיעורים השבוע עדיין בלי חדר. הם יופיעו אצל המורה כ"ללא חדר" ולא יופיעו בהדפסה לפי חדרים.
    <a routerLink="/schedule/rooms">לשיבוץ במפת החדרים</a>
  </div>
</div>

<div *ngIf="loading()" class="empty-state no-print" role="status"><span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span></div>
<div *ngIf="!loading() && data() && !sheetCount()" class="empty-state no-print">אין שיעורים להצגה בשבוע זה</div>

<!-- ── דפים ── -->
<ng-container *ngIf="!loading()">
  <section *ngFor="let s of currentSheets(); trackBy: trackSheet" class="sheet">
    <header class="sheet-head">
      <div class="sheet-title">
        <span class="kicker">{{ s.kicker }}</span>
        <h2>{{ s.title }}</h2>
      </div>
      <div class="sheet-meta">
        <span class="school">{{ brand.name() }}</span>
        <span class="dates">{{ s.subtitle }}</span>
        <span class="count">{{ s.count === 1 ? 'שיעור אחד' : s.count + ' שיעורים' }}</span>
      </div>
    </header>

    <table class="tt" [class.tt-rooms]="view() === 'day'">
      <thead>
        <tr>
          <th class="tt-time" scope="col">שעה</th>
          <ng-container *ngIf="view() !== 'day'">
            <th *ngFor="let d of dayColumns(s)" scope="col">
              <span class="col-name">{{ dayNames[d] }}</span>
              <span class="col-sub">{{ dayDate(d) }}</span>
            </th>
          </ng-container>
          <ng-container *ngIf="view() === 'day'">
            <th *ngFor="let r of roomColumns(s)" scope="col">
              <span class="col-name">{{ r.number }}</span>
              <span class="col-sub" *ngIf="r.name">{{ r.name }}</span>
            </th>
          </ng-container>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let row of s.grid.rows; let ri = index">
          <th class="tt-time" scope="row">
            <span class="period" *ngIf="row.label">{{ row.label }}</span>
            <span class="hours">{{ row.start }}{{ row.end ? '–' + row.end : '' }}</span>
          </th>
          <td *ngFor="let cell of s.grid.cells[ri]" [class.empty]="!cell.length" [class.clash]="view() !== 'teachers' && cell.length > 1">
            <div *ngFor="let l of cell" class="lesson" [ngStyle]="groupStyle(l.group)">
              <div class="lesson-top">
                <strong class="group">{{ l.group }}</strong>
                <span *ngIf="view() === 'teachers'" class="room" [class.missing]="!l.room_number">
                  {{ l.room_number ? 'חדר ' + l.room_number : 'ללא חדר' }}
                </span>
              </div>
              <span *ngIf="view() !== 'teachers' && l.teacher_name" class="teacher">{{ l.teacher_name }}</span>
              <span *ngIf="view() !== 'day' && l.subject" class="subject">{{ l.subject }}</span>
            </div>
          </td>
        </tr>
      </tbody>
    </table>
  </section>
</ng-container>
  `,
  styles: [`
    :host { display: block; }

    /* ── סרגל כלים ── */
    .toolbar { margin-bottom: 20px; display: flex; flex-direction: column; gap: 14px; }
    .toolbar-top, .toolbar-bottom { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
    .toolbar-top { justify-content: space-between; }

    .segmented { display: inline-flex; padding: 4px; gap: 2px; border-radius: 12px; background: var(--surface-2); border: 1px solid var(--border); }
    .segmented button {
      font: inherit; font-size: 0.88rem; font-weight: 700; padding: 8px 18px; border: 0; border-radius: 9px;
      background: transparent; color: var(--text-muted); cursor: pointer; transition: background .15s, color .15s;
    }
    .segmented button:hover { color: var(--text); }
    .segmented button.active { background: var(--surface); color: var(--primary); box-shadow: 0 1px 3px rgba(15, 23, 42, .12); }

    .week-nav { display: flex; align-items: center; gap: 6px; }
    .icon-btn {
      width: 34px; height: 34px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface);
      font-size: 1.25rem; line-height: 1; cursor: pointer; color: var(--text);
    }
    .icon-btn:hover { border-color: var(--primary); color: var(--primary); }
    .week-label { position: relative; display: flex; align-items: center; }
    .week-range {
      direction: ltr; font-weight: 700; font-size: 0.92rem; padding: 7px 14px; border-radius: 9px;
      border: 1px solid var(--border); background: var(--surface-2); min-width: 190px; text-align: center; cursor: pointer;
    }
    .week-label input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; }
    .week-label input::-webkit-calendar-picker-indicator { position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; }
    .link-btn { font: inherit; font-size: 0.85rem; font-weight: 700; color: var(--primary); background: none; border: 0; cursor: pointer; padding: 6px 8px; }
    .link-btn:hover { text-decoration: underline; }

    .filter { display: flex; align-items: center; gap: 8px; margin: 0; font-size: 0.85rem; font-weight: 700; color: var(--text-muted); }
    .filter select {
      min-width: 240px; font: inherit; font-size: 0.9rem; font-weight: 600; color: var(--text);
      padding: 8px 12px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface-2); cursor: pointer;
    }
    .filter select:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-glow); }
    .actions { display: flex; gap: 8px; margin-inline-start: auto; flex-wrap: wrap; }
    .hint { color: var(--text-muted); font-size: 0.82rem; margin: 0; }
    .email-result div { margin-top: 4px; font-size: 0.85rem; }
    .empty-state { text-align: center; color: var(--text-muted); padding: 48px 0; }

    /* ── דף ── */
    .sheet {
      background: #fff; color: #0f172a; border: 1px solid var(--border); border-radius: 14px;
      padding: 22px 24px; margin-bottom: 22px; box-shadow: 0 1px 2px rgba(15, 23, 42, .04);
    }
    .sheet-head {
      display: flex; justify-content: space-between; align-items: flex-end; gap: 16px;
      padding-bottom: 12px; margin-bottom: 14px; border-bottom: 2px solid #0B7F78;
    }
    .kicker { display: block; font-size: 0.72rem; font-weight: 700; color: #0B7F78; letter-spacing: .04em; margin-bottom: 2px; }
    .sheet-head h2 { margin: 0; font-size: 1.45rem; line-height: 1.2; }
    .sheet-meta { display: flex; flex-direction: column; align-items: flex-end; gap: 2px; font-size: 0.8rem; color: #475569; text-align: left; }
    .sheet-meta .school { font-weight: 700; color: #0f172a; }
    .sheet-meta .count { color: #0B7F78; font-weight: 700; }
    .sheet-meta .dates { direction: ltr; unicode-bidi: isolate; }

    /* ── טבלת מערכת ── */
    .tt { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; font-size: 0.84rem;
          border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
    .tt th, .tt td { padding: 6px; vertical-align: top; text-align: right; border-bottom: 1px solid #e2e8f0;
                     border-inline-start: 1px solid #e2e8f0; text-transform: none; letter-spacing: 0; }
    .tt tr > :first-child { border-inline-start: 0; }
    .tt tbody tr:last-child > * { border-bottom: 0; }
    .tt tbody tr:hover td { background: transparent; }

    .tt thead th { background: #f1f5f9; text-align: center; padding: 9px 6px; color: #0f172a; }
    .col-name { display: block; font-size: 0.92rem; font-weight: 800; }
    .col-sub { display: block; font-size: 0.72rem; font-weight: 500; color: #64748b; margin-top: 1px; }

    .tt-time { width: 92px; background: #f8fafc; }
    .tt tbody .tt-time { vertical-align: middle; text-align: center; }
    .tt-time .period { display: block; font-size: 0.78rem; font-weight: 800; color: #0f172a; }
    .tt-time .hours { display: block; direction: ltr; font-size: 0.72rem; color: #64748b; font-weight: 500; margin-top: 1px; }
    .tt-rooms .tt-time { width: 84px; }

    .tt td { height: 54px; background: #fff; }
    .tt td.empty { background: repeating-linear-gradient(-45deg, #fff, #fff 6px, #f8fafc 6px, #f8fafc 12px); }
    .tt td.clash { background: #fff7ed; box-shadow: inset 0 0 0 2px #fb923c; }

    .lesson {
      display: flex; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: 7px;
      background: var(--lesson-bg); border-inline-start: 4px solid var(--lesson-accent);
    }
    .lesson + .lesson { margin-top: 5px; }
    .lesson-top { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
    .group { font-size: 0.92rem; font-weight: 800; color: var(--lesson-ink); }
    .room {
      font-size: 0.7rem; font-weight: 700; padding: 1px 7px; border-radius: 999px; white-space: nowrap;
      background: #fff; color: #0f172a; border: 1px solid rgba(15, 23, 42, .12);
    }
    .room.missing { color: #b45309; border-color: #fcd34d; background: #fffbeb; }
    .teacher { font-size: 0.8rem; font-weight: 700; color: #1e293b; }
    .subject { font-size: 0.76rem; color: #475569; }

    /* ── הדפסה: A4 לרוחב, דף לכל מערכת ── */
    @media print {
      @page { size: A4 landscape; margin: 10mm; }
      .no-print { display: none !important; }
      .sheet { border: 0; border-radius: 0; box-shadow: none; padding: 0; margin: 0; break-after: page; page-break-after: always; }
      .sheet:last-of-type { break-after: auto; page-break-after: auto; }
      .sheet-head { margin-bottom: 8px; padding-bottom: 6px; }
      .sheet-head h2 { font-size: 18pt; }
      .tt { font-size: 9.5pt; break-inside: avoid; }
      .tt td { height: auto; }
      .tt td.empty { background: #fff; }
      .tt thead th, .tt-time, .lesson, .room, td.clash, .sheet-head {
        -webkit-print-color-adjust: exact; print-color-adjust: exact;
      }
    }
  `]
})
export class SchedulePrintSheetsComponent implements OnInit {
  protected readonly brand = inject(BrandingService);
  readonly dayNames = DAY_NAMES;
  readonly today = todayIsrael();

  view = signal<View>('teachers');
  week = signal(todayIsrael());
  teacherId = signal<number | null>(null);
  roomNumber = signal<string | null>(null);
  day = signal<number | null>(null);

  data = signal<PrintData | null>(null);
  loading = signal(false);
  error = signal('');
  sending = signal(false);
  emailResult = signal<EmailResult | null>(null);

  private groupStyles = new Map<string, Record<string, string>>();

  usedRooms = computed(() => {
    const d = this.data();
    return d ? roomsInUse(d.lessons, d.rooms) : [];
  });

  missingRooms = computed(() => lessonsWithoutRoom(this.data()?.lessons || []));

  private weekLabel = computed(() => {
    const d = this.data();
    return d ? `${this.fmt(d.week_start)} – ${this.fmt(d.week_end)}` : '';
  });

  teacherSheets = computed<Sheet<number>[]>(() => {
    const d = this.data();
    if (!d) return [];
    const chosen = this.teacherId();
    return d.teachers
      .filter(t => chosen === null || t.id === chosen)
      .map(t => {
        const grid = teacherGrid(d.lessons, t.id, d.periods);
        return { key: `t${t.id}`, kicker: 'מערכת שבועית · מורה', title: t.name, subtitle: this.weekLabel(), grid, count: countLessons(grid) };
      })
      .filter(s => hasLessons(s.grid));
  });

  roomSheets = computed<Sheet<number>[]>(() => {
    const d = this.data();
    if (!d) return [];
    const chosen = this.roomNumber();
    return this.usedRooms()
      .filter(r => chosen === null || r.number === chosen)
      .map(r => {
        const grid = roomGrid(d.lessons, r.number, d.periods);
        return {
          key: `r${r.number}`, kicker: 'מערכת שבועית · חדר',
          title: `חדר ${r.number}${r.name ? ' · ' + r.name : ''}`, subtitle: this.weekLabel(), grid, count: countLessons(grid),
        };
      });
  });

  daySheets = computed<Sheet<PrintRoom>[]>(() => {
    const d = this.data();
    if (!d) return [];
    const chosen = this.day();
    return d.days
      .filter(day => chosen === null || day.day === chosen)
      .map(day => {
        const grid = dayGrid(d.lessons, day.day, d.rooms, d.periods);
        return { key: `d${day.day}`, kicker: 'טבלה יומית · כל החדרים', title: `יום ${day.name}`, subtitle: this.fmt(day.date), grid, count: countLessons(grid) };
      })
      .filter(s => s.grid.columns.length > 0);
  });

  currentSheets = computed<Sheet<unknown>[]>(() => {
    switch (this.view()) {
      case 'teachers': return this.teacherSheets();
      case 'rooms': return this.roomSheets();
      default: return this.daySheets();
    }
  });

  sheetCount = computed(() => this.currentSheets().length);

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

  shiftWeek(days: number): void {
    this.changeWeek(addDays(this.data()?.week_start || this.week(), days));
  }

  fmt(date: string): string { return formatDate(date); }

  dayDate(day: number): string {
    const date = this.data()?.days.find(d => d.day === day)?.date;
    return date ? shortDate(date) : '';
  }

  dayColumns(sheet: Sheet<unknown>): number[] { return sheet.grid.columns as number[]; }
  roomColumns(sheet: Sheet<unknown>): PrintRoom[] { return sheet.grid.columns as PrintRoom[]; }

  /** צבע קבוע לכל כיתה/קבוצה, כדי שיהיה קל לזהות אותה בטבלה */
  groupStyle(group: string): Record<string, string> {
    let style = this.groupStyles.get(group);
    if (!style) {
      let hash = 0;
      for (const ch of group || '') hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      const hue = (hash * 47) % 360;
      style = {
        '--lesson-bg': `hsl(${hue} 70% 96%)`,
        '--lesson-accent': `hsl(${hue} 55% 50%)`,
        '--lesson-ink': `hsl(${hue} 60% 24%)`,
      };
      this.groupStyles.set(group, style);
    }
    return style;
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
