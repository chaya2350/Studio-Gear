import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';

type Category = 'קודש' | 'מסלול';
type LetterCategory = Category | 'כללי' | 'שיעור';
type LetterType = 'warning' | 'reprimand';
type StatusFilter = 'all' | 'exceeded' | 'near' | 'ok' | 'lesson';
type ViewMode = 'students' | 'lessons';

const STATUS_LABEL: Record<string, string> = { exceeded: 'חרגה', near: 'כמעט', ok: 'תקינה', none: 'אין נתונים' };
const LETTER_LABEL: Record<LetterType, string> = { warning: 'מכתב התרעה', reprimand: 'מכתב נזיפה' };
const LETTER_TEXT: Record<LetterType, string> = {
  warning: 'אנו מתריעות בפנייך ומבקשות להקפיד על נוכחות סדירה בכל השיעורים.',
  reprimand: 'נוכחותך אינה מספקת, ואנו מצפות ממך להקפיד על נוכחות סדירה מכאן ואילך.',
};

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

@Component({
  selector: 'app-attendance-students',
  imports: [CommonModule, FormsModule],
  template: `
<div class="page-header">
  <div>
    <h1>נוכחות תלמידות</h1>
    <p class="subtitle">ממוצעי נוכחות, תלמידות שחרגו מהסף או קרובות אליו, והפקת מכתבי התרעה ונזיפה</p>
  </div>
</div>

<p *ngIf="error()" class="req-note" role="alert">{{ error() }}</p>
<p *ngIf="message()" class="req-note" role="status">{{ message() }}</p>
<div *ngIf="loading() && !report()" class="req-note" role="status">טוענת דוח נוכחות…</div>

<ng-container *ngIf="report() as data">

  <!-- ממוצעים וספירות -->
  <div class="att-cards">
    <div class="att-card">
      <span>ממוצע נוכחות קודש</span>
      <strong>{{ data.averages['קודש'] ?? '—' }}%</strong>
      <small>סף: {{ data.thresholds.kodesh_min_pct }}%</small>
    </div>
    <div class="att-card">
      <span>ממוצע נוכחות מסלול</span>
      <strong>{{ data.averages['מסלול'] ?? '—' }}%</strong>
      <small>סף: {{ data.thresholds.track_min_pct }}%</small>
    </div>
    <div class="att-card bad">
      <span>חרגו מהסף (קודש / מסלול)</span>
      <strong>{{ data.counts['קודש'].exceeded }} / {{ data.counts['מסלול'].exceeded }}</strong>
    </div>
    <div class="att-card warn">
      <span>כמעט לחריגה (קודש / מסלול)</span>
      <strong>{{ data.counts['קודש'].near }} / {{ data.counts['מסלול'].near }}</strong>
    </div>
  </div>

  <!-- הגדרת הסף -->
  <div class="card thresholds-card">
    <div class="section-title">סף נוכחות</div>
    <div class="thresholds-row">
      <label class="field">
        <span>מינימום נוכחות קודש (%)</span>
        <input type="number" min="0" max="100" [(ngModel)]="thresholdForm.kodesh_min_pct" [disabled]="!canEditThresholds()">
      </label>
      <label class="field">
        <span>מינימום נוכחות מסלול (%)</span>
        <input type="number" min="0" max="100" [(ngModel)]="thresholdForm.track_min_pct" [disabled]="!canEditThresholds()">
      </label>
      <label class="field">
        <span>טווח "כמעט" (נקודות אחוז מעל הסף)</span>
        <input type="number" min="0" max="50" [(ngModel)]="thresholdForm.warning_margin_pct" [disabled]="!canEditThresholds()">
      </label>
      <button *ngIf="canEditThresholds()" class="btn btn-primary" (click)="saveThresholds()" [disabled]="savingThresholds()">
        {{ savingThresholds() ? 'שומרת…' : 'שמירת הסף' }}
      </button>
    </div>
    <p class="req-note" *ngIf="!canEditThresholds()">עריכת הסף זמינה למזכירה ולמנהלת המערכת בלבד.</p>
    <p class="req-note">
      חרגה: נוכחות מתחת לסף. כמעט: נוכחות בין הסף לבין הסף + {{ data.thresholds.warning_margin_pct }} נקודות.
      היעדרויות בחופשה מאושרת אינן נספרות.
      לתלמידה עם סף אישי נבדק הסף האישי במקום הכללי (עמודה "סף אישי" בטבלה). שדה ריק = ברירת המחדל.
    </p>
  </div>

  <div class="seg view-toggle" role="tablist">
    <button type="button" role="tab" [class.active]="view() === 'students'" (click)="view.set('students')">לפי תלמידות</button>
    <button type="button" role="tab" [class.active]="view() === 'lessons'" (click)="view.set('lessons')">לפי שיעורים</button>
  </div>

  <!-- נוכחות לכל שיעור -->
  <div class="card table-wrap" *ngIf="view() === 'lessons'">
    <p class="req-note">אחוז הנוכחות בכל שיעור, מכל הסריקות של הכיתה ובלי ימי חופשה מאושרים. "חרגו" — תלמידות שהנוכחות שלהן בשיעור הזה מתחת לסף.</p>
    <table>
      <thead>
        <tr><th>שיעור</th><th>כיתה</th><th>אחוז נוכחות</th><th>היעדרויות</th><th>חרגו</th><th>כמעט</th></tr>
      </thead>
      <tbody>
        <tr *ngFor="let l of visibleLessons()">
          <td><strong>{{ l.subject }}</strong></td>
          <td>{{ l.class_name }}</td>
          <td>
            <span *ngIf="l.pct !== null; else noLessonData" class="pct" [ngClass]="'status-' + l.status">{{ l.pct }}% <small>סף {{ l.min_pct }}%</small></span>
            <ng-template #noLessonData><span class="muted">אין נתונים</span></ng-template>
          </td>
          <td>{{ l.absent }}</td>
          <td><button *ngIf="l.exceeded" type="button" class="link-btn status-exceeded" (click)="showLesson(l)">{{ l.exceeded }}</button></td>
          <td><button *ngIf="l.near" type="button" class="link-btn status-near" (click)="showLesson(l)">{{ l.near }}</button></td>
        </tr>
      </tbody>
    </table>
    <p *ngIf="!visibleLessons().length" class="req-note">עדיין לא נסרקה נוכחות.</p>
  </div>

  <ng-container *ngIf="view() === 'students'">
  <p *ngIf="lessonFilter() as lf" class="req-note lesson-filter">
    מוצגות תלמידות שחרגו או קרובות לחריגה בשיעור <strong>{{ lf.subject }}</strong> ({{ lf.class_name }}).
    <button type="button" class="link-btn" (click)="lessonFilter.set(null)">הצגת כולן</button>
  </p>
  <!-- סינון -->
  <div class="card filters-card">
    <div class="seg" role="group" aria-label="קטגוריה">
      <button type="button" [class.active]="categoryFilter() === 'קודש'" (click)="categoryFilter.set('קודש')">קודש</button>
      <button type="button" [class.active]="categoryFilter() === 'מסלול'" (click)="categoryFilter.set('מסלול')">מסלול</button>
    </div>
    <div class="seg" role="group" aria-label="סטטוס">
      <button type="button" [class.active]="statusFilter() === 'all'" (click)="statusFilter.set('all')">הכל</button>
      <button type="button" [class.active]="statusFilter() === 'exceeded'" (click)="statusFilter.set('exceeded')">
        חרגו ({{ data.counts[categoryFilter()].exceeded }})
      </button>
      <button type="button" [class.active]="statusFilter() === 'near'" (click)="statusFilter.set('near')">
        כמעט ({{ data.counts[categoryFilter()].near }})
      </button>
      <button type="button" [class.active]="statusFilter() === 'ok'" (click)="statusFilter.set('ok')">
        תקינות ({{ data.counts[categoryFilter()].ok }})
      </button>
      <button type="button" [class.active]="statusFilter() === 'lesson'" (click)="statusFilter.set('lesson')" title="תלמידות שחרגו או קרובות לחריגה בשיעור מסוים">
        לפי שיעור ({{ lessonFlaggedCount() }})
      </button>
    </div>
    <select [ngModel]="classFilter()" (ngModelChange)="classFilter.set($event)" aria-label="כיתה">
      <option value="">כל הכיתות</option>
      <option *ngFor="let c of classes()" [value]="c">{{ c }}</option>
    </select>
    <input type="search" placeholder="חיפוש לפי שם" [ngModel]="search()" (ngModelChange)="search.set($event)">
  </div>

  <!-- טבלה -->
  <div class="card table-wrap">
    <table>
      <thead>
        <tr>
          <th>תלמידה</th>
          <th>כיתה</th>
          <th>קודש</th>
          <th>מסלול</th>
          <th>מכתבים שהופקו</th>
          <th>סף אישי (קודש / מסלול)</th>
          <th>הפקת מכתב</th>
        </tr>
      </thead>
      <tbody>
        <tr *ngFor="let s of visibleStudents()">
          <td>
            <strong>{{ s.name }}</strong>
            <div class="lesson-flags" *ngIf="s.subjects_exceeded?.length || s.subjects_near?.length">
              <span *ngFor="let l of s.subjects_exceeded" class="flag flag-exceeded" [title]="'סף ' + l.min_pct + '%'">{{ l.subject }} {{ l.pct }}%</span>
              <span *ngFor="let l of s.subjects_near" class="flag flag-near" [title]="'סף ' + l.min_pct + '%'">{{ l.subject }} {{ l.pct }}%</span>
            </div>
          </td>
          <td>{{ s.class_name }}</td>
          <td>
            <ng-container *ngTemplateOutlet="catCell; context: { cat: s.categories['קודש'] }"></ng-container>
          </td>
          <td>
            <ng-container *ngTemplateOutlet="catCell; context: { cat: s.categories['מסלול'] }"></ng-container>
          </td>
          <td>
            <span>{{ s.letters_count }}</span>
            <small *ngIf="s.last_letter_at" class="muted"> (אחרון: {{ s.last_letter_at | slice:0:10 }})</small>
          </td>
          <td class="override-cell">
            <input type="number" min="0" max="100" class="override-input" [placeholder]="data.thresholds.kodesh_min_pct + '%'"
              [ngModel]="draftOf(s).kodesh" [ngModelOptions]="{ standalone: true }" (ngModelChange)="setDraft(s, 'kodesh', $event)" aria-label="סף אישי לקודש">
            <input type="number" min="0" max="100" class="override-input" [placeholder]="data.thresholds.track_min_pct + '%'"
              [ngModel]="draftOf(s).track" [ngModelOptions]="{ standalone: true }" (ngModelChange)="setDraft(s, 'track', $event)" aria-label="סף אישי למסלול">
            <button class="btn btn-secondary btn-sm" [disabled]="savingOverrideId() === s.id_number" (click)="saveOverride(s)">שמירה</button>
            <small *ngIf="hasOverride(s)" class="muted">אישי</small>
          </td>
          <td class="letter-actions">
            <select (change)="setLetterCategory(s, $any($event.target).value)" aria-label="קטגוריית המכתב">
              <option *ngFor="let c of letterOptions(s)" [value]="c.value" [selected]="c.value === letterCategoryFor(s)">{{ c.label }}</option>
            </select>
            <button class="btn btn-secondary btn-sm" [disabled]="busyId() === s.id_number" (click)="issueLetter(s, 'warning')">מכתב התרעה</button>
            <button class="btn btn-secondary btn-sm" [disabled]="busyId() === s.id_number" (click)="issueLetter(s, 'reprimand')">מכתב נזיפה</button>
          </td>
        </tr>
      </tbody>
    </table>
    <p *ngIf="!visibleStudents().length" class="req-note">אין תלמידות בסינון הנוכחי.</p>
  </div>
  </ng-container>
</ng-container>

<ng-template #catCell let-cat="cat">
  <span *ngIf="cat.pct !== null; else noData" class="pct" [ngClass]="'status-' + cat.status">
    {{ cat.pct }}%
    <small>{{ statusLabel(cat.status) }} · סף {{ cat.min_pct }}%</small>
  </span>
  <ng-template #noData><span class="muted">אין נתונים</span></ng-template>
</ng-template>
`,
  styles: [`
    .att-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .att-card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 14px; display: flex; flex-direction: column; gap: 4px; }
    .att-card span { color: #6b7280; font-size: 13px; }
    .att-card strong { font-size: 24px; }
    .att-card small { color: #6b7280; }
    .att-card.bad strong { color: #b91c1c; }
    .att-card.warn strong { color: #b45309; }
    .thresholds-card, .filters-card { margin-bottom: 16px; }
    .thresholds-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
    .thresholds-row .field { display: flex; flex-direction: column; gap: 4px; min-width: 180px; }
    .filters-card { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .seg { display: inline-flex; border: 1px solid #d1d5db; border-radius: 8px; overflow: hidden; }
    .seg button { background: #fff; border: 0; padding: 7px 12px; cursor: pointer; }
    .seg button.active { background: #1f2937; color: #fff; }
    .pct { display: inline-flex; gap: 6px; align-items: baseline; font-weight: 600; }
    .pct small { font-weight: 400; }
    .status-exceeded { color: #b91c1c; }
    .status-near { color: #b45309; }
    .status-ok { color: #047857; }
    .muted { color: #6b7280; font-size: 12px; }
    .letter-actions { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .override-cell { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .override-input { width: 70px; }
    .view-toggle { margin-bottom: 12px; }
    .lesson-flags { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
    .flag { font-size: 12px; border-radius: 6px; padding: 1px 6px; }
    .flag-exceeded { background: #fee2e2; color: #b91c1c; }
    .flag-near { background: #fef3c7; color: #92400e; }
    .link-btn { background: none; border: 0; padding: 0 4px; text-decoration: underline; cursor: pointer; font: inherit; font-weight: 700; }
    .lesson-filter { display: flex; gap: 8px; align-items: center; }
  `],
})
export class AttendanceStudentsComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  readonly report = signal<any>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  readonly busyId = signal<string | null>(null);
  readonly savingThresholds = signal(false);
  readonly overrideDraft = signal<Record<string, { kodesh: number | null; track: number | null }>>({});
  readonly savingOverrideId = signal<string | null>(null);

  readonly categoryFilter = signal<Category>('קודש');
  readonly statusFilter = signal<StatusFilter>('all');
  readonly classFilter = signal('');
  readonly search = signal('');
  /** 'קודש' | 'מסלול' | 'כללי' | 'שיעור:<שם השיעור>' */
  readonly letterChoice = signal<Record<string, string>>({});
  readonly view = signal<ViewMode>('students');
  readonly lessonFilter = signal<{ subject: string; class_year: string; class_parallel: string | null; class_name: string } | null>(null);

  readonly visibleLessons = computed(() => {
    const cls = this.classFilter();
    return ((this.report()?.lessons || []) as any[]).filter(l => !cls || l.class_name === cls);
  });

  readonly lessonFlaggedCount = computed(() =>
    ((this.report()?.students || []) as any[]).filter(s => this.flaggedLessons(s).length).length);

  thresholdForm = { kodesh_min_pct: 80, track_min_pct: 80, warning_margin_pct: 5 };

  readonly canEditThresholds = computed(() => {
    const role = this.auth.user()?.role as string | undefined;
    return role === 'admin' || role === 'secretary';
  });

  readonly classes = computed<string[]>(() => {
    const names = (this.report()?.students || []).map((s: any) => String(s.class_name || '')).filter(Boolean) as string[];
    return [...new Set(names)];
  });

  readonly visibleStudents = computed(() => {
    const data = this.report();
    if (!data) return [];
    const category = this.categoryFilter();
    const status = this.statusFilter();
    const cls = this.classFilter();
    const query = this.search().trim();
    const lesson = this.lessonFilter();
    return (data.students as any[]).filter(s => {
      if (lesson) {
        return s.class_year === lesson.class_year && (s.class_parallel || null) === (lesson.class_parallel || null) &&
          this.flaggedLessons(s).some((l: any) => l.subject === lesson.subject);
      }
      if (cls && s.class_name !== cls) return false;
      if (status === 'lesson') return this.flaggedLessons(s).length > 0 && (!query || String(s.name || '').includes(query));
      if (query && !String(s.name || '').includes(query)) return false;
      if (status !== 'all' && s.categories[category].status !== status) return false;
      return true;
    });
  });

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api.getAttendanceStudentsReport().subscribe({
      next: data => {
        this.report.set(data);
        this.thresholdForm = { ...data.thresholds };
        this.loading.set(false);
      },
      error: () => {
        this.error.set('לא ניתן לטעון את דוח הנוכחות. נסי שוב.');
        this.loading.set(false);
      },
    });
  }

  draftOf(student: any): { kodesh: number | null; track: number | null } {
    return this.overrideDraft()[student.id_number] ?? {
      kodesh: student.threshold_override?.kodesh_min_pct ?? null,
      track: student.threshold_override?.track_min_pct ?? null,
    };
  }

  setDraft(student: any, field: 'kodesh' | 'track', value: any): void {
    const current = this.draftOf(student);
    const parsed = value === null || value === undefined || value === '' ? null : Number(value);
    this.overrideDraft.update(d => ({ ...d, [student.id_number]: { ...current, [field]: parsed } }));
  }

  hasOverride(student: any): boolean {
    return student.threshold_override?.kodesh_min_pct != null || student.threshold_override?.track_min_pct != null;
  }

  saveOverride(student: any): void {
    const draft = this.draftOf(student);
    this.savingOverrideId.set(student.id_number);
    this.error.set('');
    this.message.set('');
    this.api.saveStudentAttendanceThresholds(student.id_number, {
      kodesh_min_pct: draft.kodesh,
      track_min_pct: draft.track,
    }).subscribe({
      next: () => {
        this.savingOverrideId.set(null);
        this.overrideDraft.update(d => Object.fromEntries(Object.entries(d).filter(([id]) => id !== student.id_number)));
        this.message.set(`הסף האישי של ${student.name} נשמר.`);
        this.load();
      },
      error: err => {
        this.savingOverrideId.set(null);
        this.error.set(err?.error?.error || 'לא ניתן לשמור את הסף האישי.');
      },
    });
  }

  statusLabel(status: string): string {
    return STATUS_LABEL[status] ?? '';
  }

  flaggedLessons(student: any): any[] {
    return [...(student.subjects_exceeded || []), ...(student.subjects_near || [])];
  }

  letterOptions(student: any): { value: string; label: string }[] {
    return [
      { value: 'קודש', label: 'קודש' },
      { value: 'מסלול', label: 'מסלול' },
      { value: 'כללי', label: 'כללי' },
      ...this.flaggedLessons(student).map((l: any) => ({ value: `שיעור:${l.subject}`, label: `שיעור ${l.subject}` })),
    ];
  }

  showLesson(lesson: any): void {
    this.lessonFilter.set({
      subject: lesson.subject, class_year: lesson.class_year, class_parallel: lesson.class_parallel, class_name: lesson.class_name,
    });
    this.view.set('students');
  }

  letterCategoryFor(student: any): string {
    return this.letterChoice()[student.id_number] ?? this.defaultLetterCategory(student);
  }

  setLetterCategory(student: any, value: string): void {
    this.letterChoice.update(choice => ({ ...choice, [student.id_number]: value }));
  }

  private defaultLetterCategory(student: any): string {
    const kodesh = student.categories['קודש'].status;
    const track = student.categories['מסלול'].status;
    if (kodesh === 'exceeded' || kodesh === 'near') return 'קודש';
    if (track === 'exceeded' || track === 'near') return 'מסלול';
    // תקינה בקודש ובמסלול, אבל חרגה בשיעור אחד — המכתב על השיעור הזה
    const lesson = this.flaggedLessons(student)[0];
    if (lesson) return `שיעור:${lesson.subject}`;
    return 'כללי';
  }

  saveThresholds(): void {
    this.savingThresholds.set(true);
    this.error.set('');
    this.message.set('');
    this.api.saveAttendanceThresholds({
      kodesh_min_pct: Number(this.thresholdForm.kodesh_min_pct),
      track_min_pct: Number(this.thresholdForm.track_min_pct),
      warning_margin_pct: Number(this.thresholdForm.warning_margin_pct),
    }).subscribe({
      next: () => {
        this.savingThresholds.set(false);
        this.message.set('הסף נשמר והדוח עודכן.');
        this.load();
      },
      error: err => {
        this.savingThresholds.set(false);
        this.error.set(err?.error?.error || 'לא ניתן לשמור את הסף.');
      },
    });
  }

  issueLetter(student: any, type: LetterType): void {
    const choice = this.letterCategoryFor(student);
    const subject = choice.startsWith('שיעור:') ? choice.slice('שיעור:'.length) : undefined;
    const category = (subject ? 'שיעור' : choice) as LetterCategory;
    const confirmed = window.confirm(
      `להפיק ${LETTER_LABEL[type]} (${subject ? `שיעור ${subject}` : category}) ל${student.name}?\nההפקה תירשם בכרטיס התלמידה ותפורסם בלוח המודעות שלה.`
    );
    if (!confirmed) return;

    // פותחים את חלון ההדפסה מיד בתגובה ללחיצה, כדי שחוסם החלונות לא יחסום אותו
    const printWindow = window.open('', '_blank');
    this.error.set('');
    this.message.set('');
    this.busyId.set(student.id_number);

    this.api.issueAttendanceLetter({ id_number: student.id_number, letter_type: type, category, subject }).subscribe({
      next: letter => {
        this.busyId.set(null);
        const thresholds = this.report()?.thresholds;
        if (printWindow) {
          printWindow.document.write(this.letterHtml(student, letter, type, thresholds));
          printWindow.document.close();
          printWindow.focus();
          printWindow.print();
        } else {
          this.message.set('המכתב נרשם, אך חלון ההדפסה נחסם. אפשרי חלונות קופצים לאתר זה ונסי שוב להדפיס.');
        }
        this.message.set(this.message() || `${LETTER_LABEL[type]} נרשם בכרטיס של ${student.name}.`);
        this.load();
      },
      error: err => {
        this.busyId.set(null);
        printWindow?.close();
        this.error.set(err?.error?.error || 'לא ניתן להפיק את המכתב.');
      },
    });
  }

  private letterHtml(student: any, letter: any, type: LetterType, thresholds: any): string {
    const category: LetterCategory = letter.category;
    const lesson = category === 'שיעור' ? this.flaggedLessons(student).find((l: any) => l.subject === letter.subject) : null;
    const minPct = category === 'קודש' ? thresholds?.kodesh_min_pct
      : category === 'מסלול' ? thresholds?.track_min_pct
      : lesson ? lesson.min_pct
      : null;
    const where = category === 'כללי' ? 'בכלל השיעורים' : category === 'קודש' ? 'בלימודי קודש'
      : category === 'שיעור' ? `בשיעור ${letter.subject}` : 'בלימודי מסלול';
    const topic = category === 'שיעור' ? `שיעור ${letter.subject}` : category;
    const pct = letter.pct_at_issue ?? '—';
    const today = new Date().toLocaleDateString('he-IL');
    const label = LETTER_LABEL[type];
    return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<title>${escapeHtml(label)} - ${escapeHtml(student.name)}</title>
<style>
  body { font-family: Arial, sans-serif; line-height: 1.9; padding: 56px; color: #111; direction: rtl; }
  h1 { text-align: center; font-size: 22px; margin-bottom: 32px; }
  .meta { margin: 18px 0; }
  .sign { margin-top: 64px; }
  @media print { body { padding: 24px; } }
</style>
</head>
<body>
<h1>${escapeHtml(label)}</h1>
<p>תאריך: ${escapeHtml(today)}</p>
<p>לכבוד התלמידה: <strong>${escapeHtml(student.name)}</strong>${student.class_name ? `, כיתה ${escapeHtml(student.class_name)}` : ''}</p>
<p class="meta">הנדון: ${type === 'warning' ? 'התרעה' : 'נזיפה'} בשל נוכחות ${escapeHtml(topic)}</p>
<p>נוכחותך ${where} עומדת על <strong>${escapeHtml(pct)}%</strong>${minPct !== null && minPct !== undefined ? `, וסף הנוכחות הנדרש הוא ${escapeHtml(minPct)}%` : ''}.</p>
<p>${escapeHtml(LETTER_TEXT[type])}</p>
<p class="sign">בברכה,<br>המזכירות</p>
</body>
</html>`;
  }
}
