import { Component, HostListener, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { nameMatches } from '../../utils/name-search';
import { toStudyYear } from '../approvals/study-year';

interface GradeRow {
  id_number: string;
  name: string;
  class_name: string;
  track: string;
  /** הציון השמור בשרת (null = אין ציון) */
  saved: number | null;
  /** מה שמוקלד כרגע בתיבה */
  value: string;
  /** נוספה עכשיו לרשימה ועדיין לא שמורה כנבחנת */
  added: boolean;
  error: string;
}

/** ריק = אין ציון (null); מספר בין 0 ל-100; undefined = לא תקין. */
function parseGrade(value: string): number | null | undefined {
  const text = value.trim();
  if (text === '') return null;
  const grade = Number(text);
  return Number.isFinite(grade) && grade >= 0 && grade <= 100 ? grade : undefined;
}

@Component({
  selector: 'app-exam-grades',
  imports: [CommonModule, FormsModule],
  template: `
<div *ngIf="loading()" class="loading-center" role="status" aria-label="טעינת המבחן">
  <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
</div>

<p *ngIf="loadError()" class="edit-error" role="alert">{{ loadError() }}</p>

<ng-container *ngIf="!loading() && exam() as ex">
<div class="page-header">
  <div>
    <a class="back-link" (click)="back()" style="cursor:pointer;">← חזרה למבחנים</a>
    <h1>הזנת ציונים ידנית</h1>
    <p class="subtitle">
      <strong>{{ ex.name }}</strong>
      <span *ngIf="ex.subject"> · {{ ex.subject }}</span>
      <span> · {{ ex.exam_date || 'ללא תאריך' }}</span>
      <span> · {{ ex.track || 'כל המסלולים' }}{{ ex.year ? ' · ' + toStudyYear(ex.year) : '' }}</span>
    </p>
  </div>
</div>

<div *ngIf="!canEdit()" class="card notice" role="note">
  אין לך הרשאת "עדכון ציונים", ולכן הציונים מוצגים לצפייה בלבד. אפשר לבקש מהמנהלת להוסיף את ההרשאה במסך ההרשאות.
</div>

<div class="summary">
  <div class="chip"><span>נבחנות ברשימה</span><strong>{{ rows().length }}</strong></div>
  <div class="chip"><span>עם ציון</span><strong>{{ gradedCount() }}</strong></div>
  <div class="chip"><span>חסר ציון</span><strong>{{ rows().length - gradedCount() }}</strong></div>
  <div class="chip" *ngIf="average() !== null"><span>ממוצע</span><strong>{{ average() }}</strong></div>
</div>

<div class="card">
  <div class="toolbar">
    <input class="search" type="search" [(ngModel)]="query" placeholder="חיפוש תלמידה לפי שם או ת.ז." aria-label="חיפוש תלמידה">
    <select *ngIf="classFilterOptions().length > 1" [(ngModel)]="classFilter" aria-label="סינון לפי כיתה">
      <option value="">כל הכיתות</option>
      <option *ngFor="let c of classFilterOptions()" [value]="c">{{ c }}</option>
    </select>
    <label class="only-missing"><input type="checkbox" [(ngModel)]="onlyMissing"> רק חסרות ציון</label>
    <button *ngIf="canEdit()" type="button" class="btn btn-secondary btn-sm" (click)="addOpen.set(!addOpen())">
      {{ addOpen() ? 'סגירת הוספה' : '＋ הוספת נבחנות' }}
    </button>
  </div>

  <div *ngIf="canEdit() && (addOpen() || !rows().length)" class="add-panel">
    <p *ngIf="!rows().length" class="hint strong">
      למבחן הזה עדיין אין רשימת נבחנות (כנראה הודפס בלי ברקודים). בחרי מי נבחנה, ואז הקלידי ציונים.
    </p>
    <div class="add-options">
      <button *ngIf="examScopeCount() > 0" type="button" class="btn btn-secondary btn-sm" (click)="addExamScope()">
        כל התלמידות של המבחן ({{ ex.track || 'כל המסלולים' }}{{ ex.year ? ' ' + toStudyYear(ex.year) : '' }}) · {{ examScopeCount() }}
      </button>
      <div class="add-class">
        <select [(ngModel)]="classToAdd" aria-label="הוספת כיתה">
          <option value="">הוספת כיתה שלמה…</option>
          <option *ngFor="let c of classes()" [value]="c.parallel">{{ c.label }} ({{ c.count }})</option>
        </select>
        <button type="button" class="btn btn-secondary btn-sm" [disabled]="!classToAdd" (click)="addClass()">הוספה</button>
      </div>
    </div>
    <div class="add-one">
      <input type="search" [(ngModel)]="addQuery" placeholder="הוספת תלמידה בודדת — הקלידי שם או ת.ז." aria-label="הוספת תלמידה בודדת">
      <div class="add-results" *ngIf="addResults().length">
        <button type="button" *ngFor="let s of addResults()" (click)="addStudent(s)">
          <strong>{{ s.name }}</strong>
          <span>{{ s.class_name || s.year || '' }}{{ s.track ? ' · ' + s.track : '' }}</span>
        </button>
      </div>
    </div>
    <p class="hint">תלמידה שנוספה ולא קיבלה ציון לא תישמר כנבחנת במבחן.</p>
  </div>

  <div class="table-wrap" *ngIf="rows().length">
    <table class="grades-table">
      <thead>
        <tr><th>#</th><th>שם התלמידה</th><th>ת.ז.</th><th>כיתה</th><th class="grade-col">ציון</th><th></th></tr>
      </thead>
      <tbody>
        <tr *ngFor="let r of visibleRows(); let i = index" [class.dirty]="isDirty(r)" [class.invalid]="!!rowError(r)">
          <td class="num">{{ i + 1 }}</td>
          <td><strong>{{ r.name }}</strong><span *ngIf="r.added" class="tag">נוספה</span></td>
          <td class="muted">{{ r.id_number }}</td>
          <td class="muted">{{ r.class_name || '—' }}</td>
          <td class="grade-col">
            <input *ngIf="canEdit(); else readOnly"
              class="grade-input" type="text" inputmode="decimal" maxlength="5"
              [attr.data-row]="i" [attr.aria-label]="'ציון של ' + r.name"
              [ngModel]="r.value" (ngModelChange)="setValue(r, $event)"
              (keydown)="onKey($event, i)" (focus)="$any($event.target).select()"
              [disabled]="saving()" placeholder="—">
            <ng-template #readOnly>{{ r.saved ?? '—' }}</ng-template>
          </td>
          <td class="state">
            <span *ngIf="rowError(r) as err" class="err">{{ err }}</span>
            <span *ngIf="!rowError(r) && isDirty(r)" class="changed">{{ r.saved !== null && r.value.trim() === '' ? 'יימחק' : 'לא נשמר' }}</span>
            <span *ngIf="!rowError(r) && !isDirty(r) && r.saved !== null" class="ok">✓</span>
          </td>
        </tr>
      </tbody>
    </table>
    <p *ngIf="!visibleRows().length" class="hint">אין תלמידות שמתאימות לחיפוש.</p>
  </div>
  <p *ngIf="canEdit() && rows().length" class="hint">טיפ: Enter או ↓ עוברים לתלמידה הבאה, ↑ לקודמת. תיבה ריקה = אין ציון.</p>
</div>

<div *ngIf="canEdit()" class="save-bar" [class.has-changes]="dirtyCount() > 0">
  <span *ngIf="message()" class="msg" role="status">{{ message() }}</span>
  <span *ngIf="saveError()" class="err" role="alert">{{ saveError() }}</span>
  <span *ngIf="!message() && !saveError()" class="msg muted">{{ dirtyCount() ? dirtyCount() + ' שינויים שעדיין לא נשמרו' : 'אין שינויים לשמירה' }}</span>
  <button type="button" class="btn btn-secondary" (click)="discard()" [disabled]="!dirtyCount() || saving()">ביטול שינויים</button>
  <button type="button" class="btn btn-primary" (click)="save()" [disabled]="!dirtyCount() || saving()">
    <span *ngIf="saving()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <ng-container *ngIf="!saving()">שמירת הציונים</ng-container>
  </button>
</div>
</ng-container>
`,
  styles: [`
.subtitle strong { color: var(--text); }
.notice { background: var(--surface-2); margin-bottom: 14px; font-size: 0.88rem; }
.summary { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
.chip { background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius-sm); padding: 8px 14px; display: flex; flex-direction: column; min-width: 96px;
  span { font-size: 0.74rem; color: var(--text-muted); } strong { font-size: 1.15rem; } }
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 12px;
  input.search { flex: 1; min-width: 200px; }
  input, select { height: 36px; padding: 0 10px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); font: inherit; background: var(--surface); } }
.only-missing { display: flex; align-items: center; gap: 6px; font-size: 0.84rem; white-space: nowrap; input { height: auto; } }
.add-panel { border: 1.5px dashed var(--border); border-radius: var(--radius-sm); padding: 12px; margin-bottom: 14px; background: var(--surface-2); }
.add-options { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
.add-class { display: flex; gap: 6px; select { height: 32px; padding: 0 8px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); font: inherit; background: var(--surface); } }
.add-one { position: relative; input { width: 100%; height: 36px; padding: 0 10px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); font: inherit; background: var(--surface); } }
.add-results { display: flex; flex-direction: column; gap: 3px; margin-top: 6px; max-height: 220px; overflow-y: auto;
  button { text-align: right; border: 1.5px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); padding: 7px 10px; cursor: pointer; font: inherit;
    strong { display: block; font-size: 0.86rem; } span { font-size: 0.74rem; color: var(--text-muted); }
    &:hover { border-color: var(--primary); background: var(--primary-light); } } }
.hint { font-size: 0.8rem; color: var(--text-muted); margin: 8px 0 0; line-height: 1.5; }
.hint.strong { color: var(--text); font-weight: 600; margin: 0 0 10px; }
.grades-table { width: 100%; border-collapse: collapse; font-size: 0.9rem;
  th { text-align: right; font-size: 0.76rem; color: var(--text-muted); padding: 6px 8px; border-bottom: 1.5px solid var(--border); }
  td { padding: 5px 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
  tr.dirty td { background: var(--primary-light); }
  tr.invalid td { background: #fdecec; } }
.num { color: var(--text-muted); width: 32px; }
.muted { color: var(--text-muted); font-size: 0.82rem; }
.grade-col { width: 110px; }
.grade-input { width: 80px; height: 34px; text-align: center; font: inherit; font-size: 1rem; font-weight: 700; border: 1.5px solid var(--border); border-radius: var(--radius-sm); background: var(--surface);
  &:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); } }
.tag { margin-right: 6px; font-size: 0.7rem; background: var(--surface-2); border-radius: 10px; padding: 1px 7px; color: var(--text-muted); }
.state { font-size: 0.76rem; white-space: nowrap; }
.state .ok { color: var(--primary); font-weight: 700; }
.state .changed { color: var(--primary); }
.err { color: var(--danger); font-weight: 600; }
.save-bar { position: sticky; bottom: 0; z-index: 5; margin-top: 14px; display: flex; align-items: center; gap: 10px; justify-content: flex-end;
  background: var(--surface); border: 1.5px solid var(--border); border-radius: var(--radius-sm); padding: 10px 14px; box-shadow: 0 -4px 14px rgba(0,0,0,0.06);
  .msg { margin-left: auto; font-size: 0.86rem; color: var(--primary); font-weight: 600; }
  .msg.muted { color: var(--text-muted); font-weight: 400; }
  .err { margin-left: auto; font-size: 0.86rem; } }
.save-bar.has-changes { border-color: var(--primary); }
`]
})
export class ExamGradesComponent implements OnInit {
  exam = signal<any | null>(null);
  rows = signal<GradeRow[]>([]);
  loading = signal(true);
  loadError = signal('');
  saving = signal(false);
  message = signal('');
  saveError = signal('');
  addOpen = signal(false);
  classes = signal<{ parallel: string; label: string; count: number }[]>([]);
  private allStudents = signal<any[]>([]);

  query = '';
  classFilter = '';
  onlyMissing = false;
  classToAdd = '';
  addQuery = '';

  toStudyYear = toStudyYear;

  canEdit = computed(() => this.auth.hasPermission('grades'));
  gradedCount = computed(() => this.rows().filter(r => r.saved !== null).length);
  average = computed(() => {
    const graded = this.rows().filter(r => r.saved !== null);
    if (!graded.length) return null;
    return (graded.reduce((sum, r) => sum + (r.saved as number), 0) / graded.length).toFixed(1);
  });
  classFilterOptions = computed(() =>
    [...new Set(this.rows().map(r => r.class_name).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'he')));

  constructor(
    private api: ApiService,
    private auth: AuthService,
    private route: ActivatedRoute,
    public router: Router,
  ) {}

  ngOnInit() {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.api.getExam(id).subscribe({
      next: exam => {
        this.exam.set(exam);
        this.rows.set((exam.students || []).map((s: any) => this.toRow(s, false)));
        this.loading.set(false);
      },
      error: err => {
        this.loadError.set(err?.error?.error || 'לא ניתן לטעון את המבחן');
        this.loading.set(false);
      },
    });
    if (this.auth.hasPermission('grades')) {
      this.api.getStudents(undefined, true).subscribe(list => this.allStudents.set(list || []));
      this.api.getStudentClasses().subscribe(list => this.classes.set(list || []));
    }
  }

  private toRow(s: any, added: boolean): GradeRow {
    const saved = s.grade == null ? null : Number(s.grade);
    return {
      id_number: String(s.id_number),
      name: s.name || '',
      class_name: s.class_name || '',
      track: s.track || '',
      saved,
      value: saved === null ? '' : String(saved),
      added,
      error: '',
    };
  }

  visibleRows(): GradeRow[] {
    const q = this.query.trim();
    return this.rows().filter(r =>
      (!q || nameMatches(r.name, q) || r.id_number.includes(q)) &&
      (!this.classFilter || r.class_name === this.classFilter) &&
      (!this.onlyMissing || r.saved === null || this.isDirty(r)));
  }

  isDirty(r: GradeRow): boolean {
    const parsed = parseGrade(r.value);
    if (parsed === undefined) return true;
    return parsed !== r.saved;
  }

  rowError(r: GradeRow): string {
    if (r.error) return r.error;
    return parseGrade(r.value) === undefined ? 'ציון בין 0 ל-100' : '';
  }

  dirtyCount(): number {
    return this.rows().filter(r => this.isDirty(r)).length;
  }

  setValue(r: GradeRow, value: string) {
    r.value = value;
    r.error = '';
    this.message.set('');
    this.saveError.set('');
    this.rows.set([...this.rows()]);
  }

  onKey(event: KeyboardEvent, index: number) {
    const step = event.key === 'Enter' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const next = document.querySelector<HTMLInputElement>(`.grade-input[data-row="${index + step}"]`);
    next?.focus();
  }

  // ── הוספת נבחנות ──
  private studentTracks(track: string): string[] {
    return String(track || '').split('/').map(t => t.trim()).filter(Boolean);
  }

  private examScopeStudents(): any[] {
    const exam = this.exam();
    if (!exam || (!exam.track && !exam.year)) return [];
    return this.allStudents().filter(s =>
      (!exam.year || String(s.year || '') === String(exam.year)) &&
      (!exam.track || this.studentTracks(s.track).includes(exam.track)));
  }

  examScopeCount(): number {
    const listed = new Set(this.rows().map(r => r.id_number));
    return this.examScopeStudents().filter(s => !listed.has(String(s.id_number))).length;
  }

  addResults(): any[] {
    const q = this.addQuery.trim();
    if (q.length < 2) return [];
    const listed = new Set(this.rows().map(r => r.id_number));
    return this.allStudents()
      .filter(s => !listed.has(String(s.id_number)) && (nameMatches(s.name, q) || String(s.id_number).includes(q)))
      .slice(0, 12);
  }

  private addMany(students: any[]) {
    const listed = new Set(this.rows().map(r => r.id_number));
    const fresh = students.filter(s => !listed.has(String(s.id_number))).map(s => this.toRow({ ...s, grade: null }, true));
    if (!fresh.length) {
      this.message.set('כל התלמידות האלה כבר ברשימה');
      return;
    }
    this.rows.set([...this.rows(), ...fresh].sort((a, b) => a.name.localeCompare(b.name, 'he')));
    this.message.set(`נוספו ${fresh.length} תלמידות לרשימה`);
  }

  addExamScope() { this.addMany(this.examScopeStudents()); }

  addClass() {
    const [year, parallel] = this.classToAdd.split('_');
    this.addMany(this.allStudents().filter(s =>
      String(s.year || '').trim() === year && String(s.parallel || '').trim() === parallel));
    this.classToAdd = '';
  }

  addStudent(s: any) {
    this.addMany([s]);
    this.addQuery = '';
  }

  // ── שמירה ──
  discard() {
    this.rows.set(this.rows()
      .filter(r => !r.added || r.saved !== null)
      .map(r => ({ ...r, value: r.saved === null ? '' : String(r.saved), error: '' })));
    this.message.set('');
    this.saveError.set('');
  }

  save() {
    const exam = this.exam();
    if (!exam) return;
    const dirty = this.rows().filter(r => this.isDirty(r));
    const invalid = dirty.filter(r => parseGrade(r.value) === undefined);
    if (invalid.length) {
      this.saveError.set(`יש ${invalid.length} ציונים לא תקינים (מסומנים באדום). ציון חייב להיות בין 0 ל-100.`);
      return;
    }
    const clearing = dirty.filter(r => r.saved !== null && r.value.trim() === '');
    if (clearing.length && !confirm(`למחוק ${clearing.length} ציונים קיימים (תיבות שרוקנו)?`)) return;

    this.saving.set(true);
    this.message.set('');
    this.saveError.set('');
    const grades = dirty.map(r => ({ id_number: r.id_number, grade: parseGrade(r.value) as number | null }));
    this.api.saveExamGrades(exam.id, grades).subscribe({
      next: res => {
        const savedIds = new Set(grades.map(g => g.id_number));
        this.rows.set(this.rows().map(r => {
          if (!savedIds.has(r.id_number)) return r;
          const grade = parseGrade(r.value) as number | null;
          return { ...r, saved: grade, value: grade === null ? '' : String(grade), added: r.added && grade === null, error: '' };
        }));
        this.saving.set(false);
        this.message.set(`נשמרו ${res.saved} ציונים${res.cleared ? `, נמחקו ${res.cleared}` : ''} ✓`);
      },
      error: err => {
        this.saving.set(false);
        const invalidRows: { id_number: string; error: string }[] = err?.error?.invalid || [];
        if (invalidRows.length) {
          const byId = new Map(invalidRows.map(i => [i.id_number, i.error]));
          this.rows.set(this.rows().map(r => byId.has(r.id_number) ? { ...r, error: byId.get(r.id_number) || '' } : r));
        }
        this.saveError.set(err?.status === 403
          ? 'אין לך הרשאת עדכון ציונים'
          : (err?.error?.error || 'שגיאה בשמירת הציונים. שום ציון לא נשמר, נסי שוב.'));
      },
    });
  }

  back() {
    if (this.dirtyCount() && !confirm('יש ציונים שלא נשמרו. לצאת בלי לשמור?')) return;
    this.router.navigate(['/exams']);
  }

  @HostListener('window:beforeunload', ['$event'])
  warnOnUnsaved(event: BeforeUnloadEvent) {
    if (this.dirtyCount()) event.preventDefault();
  }
}
