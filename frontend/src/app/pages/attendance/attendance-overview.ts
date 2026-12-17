import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HDate } from '@hebcal/core';
import {
  ApiService, AttendanceLessonRow, AttendanceOverview, AttendanceOverviewRow, AttendanceStatus, AttendanceThresholds
} from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { BrandingService } from '../../services/branding.service';
import { toStudyYear } from '../approvals/study-year';
import {
  AttendanceLetterCategory, AttendanceLetterType, LETTER_TYPE_LABELS, printAttendanceLetter
} from '../../utils/attendance-letter';

type StatusFilter = 'attention' | 'below' | 'near' | 'all';
type ViewMode = 'students' | 'lessons';

const STATUS_LABELS: Record<AttendanceStatus, string> = {
  below: 'חרגה', near: 'קרובה לחריגה', ok: 'תקין', no_data: 'אין נתונים',
};

/** סוג המכתב הבא שמוצע לפי מספר המכתבים שכבר נשלחו. */
export function suggestedLetterType(lettersCount: number): AttendanceLetterType {
  if (lettersCount <= 0) return 'warning';
  if (lettersCount === 1) return 'reprimand';
  return 'final';
}

@Component({
  selector: 'app-attendance-overview',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<div class="page-header">
  <div>
    <h1>נוכחות תלמידות</h1>
    <p class="subtitle">ממוצעי נוכחות, תלמידות שחרגו מהנדרש ותלמידות שקרובות לחריגה. ימי חופשה מאושרים (חתונה, אירוסין וחופשות שהוזנו) אינם נספרים.</p>
  </div>
</div>

<div *ngIf="error()" class="alert alert-error" role="alert">{{ error() }}</div>

<div class="card thresholds-card" *ngIf="thresholdsDraft as t">
  <div class="section-title">אחוזי נוכחות נדרשים בסמינר</div>
  <p class="hint">האחוזים חלים על כל התלמידות. הנוכחות של כל תלמידה מחושבת אוטומטית מתוך הנוכחות שנסרקה.</p>
  <div class="threshold-row">
    <label class="form-group">
      <span>קודש (%)</span>
      <input type="number" min="0" max="100" [(ngModel)]="t.kodesh" [disabled]="!canManagePolicy()">
    </label>
    <label class="form-group">
      <span>מסלול (%)</span>
      <input type="number" min="0" max="100" [(ngModel)]="t.track" [disabled]="!canManagePolicy()">
    </label>
    <label class="form-group">
      <span>"קרובה לחריגה" — עד כמה אחוזים מעל הסף</span>
      <input type="number" min="0" max="30" [(ngModel)]="t.near_margin" [disabled]="!canManagePolicy()">
    </label>
    <button *ngIf="canManagePolicy()" class="btn btn-primary" type="button" [disabled]="savingThresholds()" (click)="saveThresholds()">
      {{ savingThresholds() ? 'שומרת…' : 'שמירה' }}
    </button>
  </div>
  <div *ngIf="thresholdsMessage()" class="alert alert-success" role="status">{{ thresholdsMessage() }}</div>
</div>

<div class="stats" *ngIf="overview() as o">
  <div class="stat"><span class="stat-value">{{ pct(o.summary.average_kodesh) }}</span><span class="stat-label">ממוצע נוכחות בקודש</span></div>
  <div class="stat"><span class="stat-value">{{ pct(o.summary.average_track) }}</span><span class="stat-label">ממוצע נוכחות במסלול</span></div>
  <div class="stat"><span class="stat-value">{{ pct(o.summary.average_overall) }}</span><span class="stat-label">ממוצע כללי</span></div>
  <button type="button" class="stat stat-below" (click)="showStatus('below')"><span class="stat-value">{{ o.summary.below }}</span><span class="stat-label">חרגו מהנדרש</span></button>
  <button type="button" class="stat stat-near" (click)="showStatus('near')"><span class="stat-value">{{ o.summary.near }}</span><span class="stat-label">קרובות לחריגה</span></button>
</div>

<div class="segmented view-toggle" role="tablist" *ngIf="overview()">
  <button type="button" role="tab" [class.active]="view() === 'students'" (click)="view.set('students')">לפי תלמידות</button>
  <button type="button" role="tab" [class.active]="view() === 'lessons'" (click)="view.set('lessons')">לפי שיעורים</button>
</div>

<div class="card" *ngIf="overview() && view() === 'lessons'">
  <p class="hint">אחוז הנוכחות בכל שיעור מחושב מכל הסריקות של הכיתה, בלי ימי חופשה מאושרים. "חרגו" — תלמידות שהנוכחות שלהן בשיעור הזה נמוכה מהנדרש.</p>
  <div class="filters">
    <select [ngModel]="classFilter()" (ngModelChange)="classFilter.set($event)" aria-label="כיתה">
      <option value="">כל הכיתות</option>
      <option *ngFor="let c of classes()" [value]="c">{{ c }}</option>
    </select>
  </div>
  <div *ngIf="!lessonRows().length" class="hint empty">עדיין לא נסרקה נוכחות.</div>
  <div class="table-scroll" *ngIf="lessonRows().length">
    <table class="att-table">
      <thead><tr><th>שיעור</th><th>כיתה</th><th>סוג</th><th>שיעורים שנסרקו</th><th>אחוז נוכחות</th><th>היעדרויות</th><th>חרגו</th><th>קרובות</th></tr></thead>
      <tbody>
        <tr *ngFor="let l of lessonRows()">
          <td>{{ l.subject }}</td>
          <td>{{ lessonClass(l) }}</td>
          <td>{{ categoryLabel(l.category) }}</td>
          <td>{{ l.sessions }}</td>
          <td><span class="pct" [class]="'pct-' + lessonStatus(l)">{{ pct(l.pct) }}</span></td>
          <td>{{ l.absent }}</td>
          <td><button *ngIf="l.below" type="button" class="link-btn" (click)="showLessonStudents(l, 'below')">{{ l.below }}</button></td>
          <td><button *ngIf="l.near" type="button" class="link-btn" (click)="showLessonStudents(l, 'near')">{{ l.near }}</button></td>
        </tr>
      </tbody>
    </table>
  </div>
</div>

<div class="card" *ngIf="overview() && view() === 'students'">
  <div *ngIf="subjectFilter()" class="alert alert-warning subject-filter">
    מוצגות תלמידות {{ subjectFilter()!.status === 'below' ? 'שחרגו' : 'שקרובות לחריגה' }} בשיעור {{ subjectFilter()!.subject }}
    <button type="button" class="link-btn" (click)="subjectFilter.set(null)">הצגת כולן</button>
  </div>
  <div class="filters">
    <div class="segmented" role="group" aria-label="סינון לפי מצב">
      <button type="button" *ngFor="let f of filters" [class.active]="statusFilter() === f.id" (click)="statusFilter.set(f.id); subjectFilter.set(null)">{{ f.label }}</button>
    </div>
    <select [ngModel]="classFilter()" (ngModelChange)="classFilter.set($event)" aria-label="כיתה">
      <option value="">כל הכיתות</option>
      <option *ngFor="let c of classes()" [value]="c">{{ c }}</option>
    </select>
    <input type="search" [ngModel]="query()" (ngModelChange)="query.set($event)" placeholder="חיפוש תלמידה" aria-label="חיפוש תלמידה">
  </div>

  <div *ngIf="!rows().length" class="hint empty">אין תלמידות שמתאימות לסינון.</div>

  <div class="table-scroll" *ngIf="rows().length">
    <table class="att-table">
      <thead>
        <tr>
          <th>תלמידה</th><th>כיתה</th><th>קודש</th><th>מסלול</th><th>כללי</th><th>ימי חופשה</th><th>מכתבים</th><th></th>
        </tr>
      </thead>
      <tbody>
        <ng-container *ngFor="let r of rows(); trackBy: trackById">
          <tr [class]="'row-' + r.status">
            <td>
              <a [routerLink]="['/students', r.id_number]">{{ r.name }}</a>
              <div class="lesson-flags" *ngIf="r.subjects_below.length || r.subjects_near.length">
                <span *ngFor="let s of r.subjects_below" class="flag flag-below" [title]="'נדרש ' + s.required_pct + '%'">{{ s.subject }} {{ pct(s.pct) }}</span>
                <span *ngFor="let s of r.subjects_near" class="flag flag-near" [title]="'נדרש ' + s.required_pct + '%'">{{ s.subject }} {{ pct(s.pct) }}</span>
              </div>
            </td>
            <td>{{ className(r) }}</td>
            <td><span class="pct" [class]="'pct-' + (r.kodesh.status || 'no_data')">{{ pct(r.kodesh.pct) }}</span></td>
            <td><span class="pct" [class]="'pct-' + (r.track_attendance.status || 'no_data')">{{ pct(r.track_attendance.pct) }}</span></td>
            <td>{{ pct(r.overall.pct) }}</td>
            <td>{{ r.excused_days || '' }}</td>
            <td>
              <span *ngIf="r.last_letter" class="letter-chip" [title]="'נשלחו ' + r.letters_count + ' מכתבים'">
                {{ r.last_letter.label }} · {{ date(r.last_letter.issued_date) }}
              </span>
            </td>
            <td>
              <button *ngIf="canIssueLetters() && r.status !== 'no_data'" type="button" class="btn btn-secondary btn-sm"
                (click)="openLetter(r)">{{ letterFor()?.id_number === r.id_number ? 'סגירה' : 'הפקת מכתב' }}</button>
            </td>
          </tr>
          <tr *ngIf="letterFor()?.id_number === r.id_number" class="letter-row">
            <td colspan="8">
              <div class="letter-form">
                <label class="form-group">
                  <span>סוג המכתב</span>
                  <select [(ngModel)]="letterType">
                    <option *ngFor="let t of letterTypes" [value]="t.id">{{ t.label }}</option>
                  </select>
                </label>
                <label class="form-group">
                  <span>בעניין</span>
                  <select [(ngModel)]="letterTarget">
                    <option value="kodesh">נוכחות בקודש ({{ pct(r.kodesh.pct) }})</option>
                    <option value="track">נוכחות במסלול ({{ pct(r.track_attendance.pct) }})</option>
                    <option value="overall">נוכחות כללית ({{ pct(r.overall.pct) }})</option>
                    <option *ngFor="let s of flaggedSubjects(r)" [value]="'subject:' + s.subject">שיעור {{ s.subject }} ({{ pct(s.pct) }})</option>
                  </select>
                </label>
                <label class="form-group grow">
                  <span>הערה במכתב (לא חובה)</span>
                  <input [(ngModel)]="letterNote" maxlength="1000">
                </label>
                <label class="check">
                  <input type="checkbox" [(ngModel)]="letterNotify"> לפרסם בלוח של התלמידה שנשלח מכתב
                </label>
                <button type="button" class="btn btn-primary" [disabled]="issuing()" (click)="issueLetter(r)">
                  {{ issuing() ? 'מפיקה…' : 'הפקה והדפסה' }}
                </button>
              </div>
            </td>
          </tr>
        </ng-container>
      </tbody>
    </table>
  </div>
</div>
<div *ngIf="!overview() && !error()" class="hint">טוענת נתוני נוכחות…</div>
`,
  styles: [`
.thresholds-card { margin-bottom: 16px; }
.threshold-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.threshold-row .form-group { min-width: 140px; margin: 0; }
.hint { color: var(--text-muted, #6b7280); font-size: .9rem; }
.empty { padding: 16px 0; }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-bottom: 16px; }
.stat { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; border-radius: 14px; background: var(--surface, #fff);
  border: 1px solid var(--border, #e5e7eb); text-align: right; font: inherit; }
button.stat { cursor: pointer; }
.stat-value { font-size: 1.6rem; font-weight: 800; }
.stat-label { color: var(--text-muted, #6b7280); font-size: .85rem; }
.stat-below .stat-value { color: #b91c1c; }
.stat-near .stat-value { color: #b45309; }
.filters { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-bottom: 12px; }
.segmented { display: inline-flex; border: 1px solid var(--border, #e5e7eb); border-radius: 10px; overflow: hidden; }
.segmented button { border: 0; background: transparent; padding: 7px 12px; font: inherit; cursor: pointer; }
.segmented button.active { background: var(--primary, #4f46e5); color: #fff; }
.filters select, .filters input { padding: 7px 10px; border-radius: 10px; border: 1px solid var(--border, #e5e7eb); font: inherit; }
.table-scroll { overflow-x: auto; }
.att-table { width: 100%; border-collapse: collapse; }
.att-table th, .att-table td { padding: 9px 10px; border-bottom: 1px solid var(--border, #eef0f3); text-align: right; white-space: nowrap; }
.att-table th { font-size: .85rem; color: var(--text-muted, #6b7280); font-weight: 600; }
.pct { display: inline-block; min-width: 48px; padding: 2px 8px; border-radius: 999px; font-weight: 700; text-align: center; }
.pct-below { background: #fee2e2; color: #b91c1c; }
.pct-near { background: #fef3c7; color: #92400e; }
.pct-ok { background: #dcfce7; color: #166534; }
.pct-no_data { color: #9ca3af; }
.letter-chip { font-size: .82rem; background: #f3f4f6; border-radius: 8px; padding: 2px 8px; }
.letter-row td { background: #fafaf9; white-space: normal; }
.letter-form { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.letter-form .form-group { margin: 0; min-width: 160px; }
.letter-form .grow { flex: 1; min-width: 220px; }
.check { display: flex; align-items: center; gap: 6px; font-size: .9rem; }
.btn-sm { padding: 5px 10px; font-size: .85rem; }
.view-toggle { margin-bottom: 12px; background: var(--surface, #fff); }
.lesson-flags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.flag { font-size: .75rem; border-radius: 6px; padding: 1px 6px; }
.flag-below { background: #fee2e2; color: #b91c1c; }
.flag-near { background: #fef3c7; color: #92400e; }
.link-btn { background: none; border: 0; padding: 0 4px; color: var(--primary, #4f46e5); text-decoration: underline; cursor: pointer; font: inherit; }
.subject-filter { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
`],
})
export class AttendanceOverviewComponent implements OnInit {
  private readonly api = inject(ApiService);
  protected readonly auth = inject(AuthService);
  private readonly brand = inject(BrandingService);

  readonly overview = signal<AttendanceOverview | null>(null);
  readonly error = signal('');
  readonly statusFilter = signal<StatusFilter>('attention');
  readonly classFilter = signal('');
  readonly query = signal('');
  readonly savingThresholds = signal(false);
  readonly thresholdsMessage = signal('');
  readonly letterFor = signal<AttendanceOverviewRow | null>(null);
  readonly issuing = signal(false);
  readonly view = signal<ViewMode>('students');
  readonly subjectFilter = signal<{ subject: string; classKey: string; status: 'below' | 'near' } | null>(null);

  thresholdsDraft: AttendanceThresholds | null = null;
  letterType: AttendanceLetterType = 'warning';
  /** 'kodesh' | 'track' | 'overall' | 'subject:<שם השיעור>' */
  letterTarget = 'kodesh';
  letterNote = '';
  letterNotify = true;

  readonly filters: { id: StatusFilter; label: string }[] = [
    { id: 'attention', label: 'דורשות תשומת לב' },
    { id: 'below', label: 'חרגו' },
    { id: 'near', label: 'קרובות לחריגה' },
    { id: 'all', label: 'כולן' },
  ];
  readonly letterTypes = (Object.keys(LETTER_TYPE_LABELS) as AttendanceLetterType[])
    .map(id => ({ id, label: LETTER_TYPE_LABELS[id] }));

  readonly classes = computed(() => {
    const names = new Set((this.overview()?.students || []).map(r => this.className(r)).filter(Boolean));
    return [...names].sort((a, b) => a.localeCompare(b, 'he'));
  });

  readonly rows = computed(() => {
    const filter = this.statusFilter();
    const cls = this.classFilter();
    const q = this.query().trim();
    const lesson = this.subjectFilter();
    const rank: Record<AttendanceStatus, number> = { below: 0, near: 1, ok: 2, no_data: 3 };
    return (this.overview()?.students || [])
      .filter(r => lesson
        ? this.classKey(r.class_year, r.class_parallel) === lesson.classKey &&
          (lesson.status === 'below' ? r.subjects_below : r.subjects_near).some(s => s.subject === lesson.subject)
        : filter === 'all' || (filter === 'attention' ? r.status === 'below' || r.status === 'near' : r.status === filter))
      .filter(r => !cls || this.className(r) === cls)
      .filter(r => !q || r.name.includes(q) || r.id_number.includes(q))
      .sort((a, b) => rank[a.status] - rank[b.status] || (this.lowest(a) - this.lowest(b)) || a.name.localeCompare(b.name, 'he'));
  });

  readonly lessonRows = computed(() => {
    const cls = this.classFilter();
    return (this.overview()?.lessons || []).filter(l => !cls || this.lessonClass(l) === cls);
  });

  ngOnInit() { this.load(); }

  canManagePolicy() {
    const role = this.auth.user()?.role;
    return role === 'admin' || role === 'secretary';
  }

  canIssueLetters() { return this.auth.hasPermission('attendance', 'edit'); }

  load() {
    this.api.getAttendanceOverview().subscribe({
      next: overview => {
        this.overview.set(overview);
        this.thresholdsDraft = { ...overview.thresholds };
        this.error.set('');
      },
      error: err => this.error.set(err?.error?.error || 'לא ניתן לטעון את נתוני הנוכחות'),
    });
  }

  saveThresholds() {
    if (!this.thresholdsDraft) return;
    this.savingThresholds.set(true);
    this.thresholdsMessage.set('');
    this.api.saveAttendanceThresholds({
      kodesh: Number(this.thresholdsDraft.kodesh),
      track: Number(this.thresholdsDraft.track),
      near_margin: Number(this.thresholdsDraft.near_margin),
    }).subscribe({
      next: () => {
        this.savingThresholds.set(false);
        this.thresholdsMessage.set('האחוזים נשמרו והנוכחות חושבה מחדש לכל התלמידות');
        this.load();
      },
      error: err => {
        this.savingThresholds.set(false);
        this.error.set(err?.error?.error || 'השמירה נכשלה');
      },
    });
  }

  openLetter(row: AttendanceOverviewRow) {
    if (this.letterFor()?.id_number === row.id_number) { this.letterFor.set(null); return; }
    this.letterType = suggestedLetterType(row.letters_count);
    this.letterTarget = this.worstTarget(row);
    this.letterNote = '';
    this.letterNotify = true;
    this.letterFor.set(row);
  }

  issueLetter(row: AttendanceOverviewRow) {
    this.issuing.set(true);
    const isSubject = this.letterTarget.startsWith('subject:');
    const category: AttendanceLetterCategory = isSubject ? 'subject' : this.letterTarget as AttendanceLetterCategory;
    this.api.issueAttendanceLetter(row.id_number, {
      letter_type: this.letterType, category, subject: isSubject ? this.letterTarget.slice('subject:'.length) : undefined,
      note: this.letterNote, notify_student: this.letterNotify,
    }).subscribe({
      next: letter => {
        this.issuing.set(false);
        this.letterFor.set(null);
        const opened = printAttendanceLetter({
          letterType: letter.letter_type,
          category: letter.category,
          subject: letter.subject,
          studentName: row.name,
          className: this.className(row),
          attendancePct: letter.attendance_pct,
          requiredPct: letter.required_pct,
          note: letter.note,
          issuedDate: letter.issued_date,
          hebrewDate: new HDate(new Date(`${letter.issued_date}T12:00:00`)).renderGematriya(true),
          seminaryName: this.brand.fullName(),
        });
        if (!opened) this.error.set('המכתב נשמר, אבל הדפדפן חסם את חלון ההדפסה. אפשר לאפשר חלונות קופצים ולהדפיס שוב מכרטיס התלמידה.');
        this.load();
      },
      error: err => {
        this.issuing.set(false);
        this.error.set(err?.error?.error || 'הפקת המכתב נכשלה');
      },
    });
  }

  className(r: AttendanceOverviewRow) {
    const year = toStudyYear(r.class_year || '');
    return `${year}${r.class_parallel || ''}`.trim();
  }

  pct(value: number | null | undefined) { return value === null || value === undefined ? '—' : `${value}%`; }

  date(value: string) { return value ? value.split('-').reverse().join('/') : ''; }

  statusLabel(status: AttendanceStatus) { return STATUS_LABELS[status]; }

  trackById(_: number, r: AttendanceOverviewRow) { return r.id_number; }

  private lowest(r: AttendanceOverviewRow) {
    const values = [r.kodesh.pct, r.track_attendance.pct].filter((v): v is number => v !== null);
    return values.length ? Math.min(...values) : 101;
  }

  showStatus(status: StatusFilter) {
    this.statusFilter.set(status);
    this.subjectFilter.set(null);
    this.view.set('students');
  }

  flaggedSubjects(r: AttendanceOverviewRow) { return [...r.subjects_below, ...r.subjects_near]; }

  lessonClass(l: AttendanceLessonRow) { return `${toStudyYear(l.class_year || '')}${l.class_parallel || ''}`.trim(); }

  lessonStatus(l: AttendanceLessonRow): AttendanceStatus {
    const t = this.overview()?.thresholds;
    if (!t || l.pct === null) return 'no_data';
    const required = l.category === 'track' ? t.track : t.kodesh;
    return l.pct < required ? 'below' : l.pct < required + t.near_margin ? 'near' : 'ok';
  }

  categoryLabel(category: string) { return ({ kodesh: 'קודש', track: 'מסלול', prayer: 'תפילה' } as Record<string, string>)[category] || ''; }

  showLessonStudents(l: AttendanceLessonRow, status: 'below' | 'near') {
    this.subjectFilter.set({ subject: l.subject, classKey: this.classKey(l.class_year, l.class_parallel), status });
    this.view.set('students');
  }

  private classKey(year: string, parallel: string) { return `${year || ''}|${parallel || ''}`; }

  /** ברירת המחדל במכתב: התחום החמור ביותר; אם החריגה היא רק בשיעור אחד — השיעור הזה. */
  private worstTarget(r: AttendanceOverviewRow): string {
    const rank: Record<AttendanceStatus, number> = { below: 3, near: 2, ok: 1, no_data: 0 };
    const kodesh = rank[r.kodesh.status || 'no_data'];
    const track = rank[r.track_attendance.status || 'no_data'];
    const best = Math.max(kodesh, track);
    const subject = r.subjects_below[0] || r.subjects_near[0];
    if (subject && rank[subject.status] > best) return `subject:${subject.subject}`;
    return track > kodesh ? 'track' : 'kodesh';
  }
}
