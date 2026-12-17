import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { nameMatches } from '../../utils/name-search';
import { toStudyYear } from '../approvals/study-year';
import { collectTrackNames } from '../../utils/track-names';
import { printA4LabelSheet } from '../../utils/label-print';
import { ExamAnalyticsComponent } from '../../components/exam-analytics/exam-analytics';
import { isUpcomingExam } from './upcoming-exams';

@Component({
selector: 'app-exams',
imports: [CommonModule, FormsModule, ExamAnalyticsComponent],
template: `
<div class="page-header">
<div>
<h1> מבחנים</h1>
<p class="subtitle">הפקת ברקודים למבחנים, סריקה ורישום ציונים</p>
</div>
<div class="header-actions">
<button *ngIf="canEnterGrades()" class="btn btn-secondary" (click)="openGradePicker()" title="למבחנים שהודפסו בלי ברקוד">✎ הזנת ציונים ידנית</button>
<button class="btn btn-primary" (click)="openNewExam()">＋ מבחן חדש</button>
</div>
</div>

<!-- בחירת מבחן להזנת ציונים ידנית — כל המבחנים, גם ישנים -->
<div *ngIf="gradePickerOpen()" class="modal-backdrop" (click)="gradePickerOpen.set(false)">
  <div class="modal-card" (click)="$event.stopPropagation()" style="width:min(560px,95vw)" role="dialog" aria-label="בחירת מבחן להזנת ציונים">
    <div class="modal-title">✎ הזנת ציונים ידנית</div>
    <p class="mode-desc">בחרי את המבחן. ייפתח דף עם רשימת הנבחנות, ותוכלי להקליד ציון לכל אחת.</p>
    <div class="form-group">
      <input [(ngModel)]="gradePickerQuery" placeholder="חיפוש לפי שם מבחן, מקצוע או מסלול" autofocus aria-label="חיפוש מבחן">
    </div>
    <div class="exam-list picker-list">
      <div *ngFor="let e of gradePickerExams()" class="exam-row" (click)="goToGrades(e)">
        <div class="exam-row-info">
          <strong>{{ e.name }}</strong>
          <span>{{ e.exam_date || 'ללא תאריך' }}{{ e.subject ? ' · ' + e.subject : '' }} · {{ e.track || 'כל המסלולים' }}{{ e.year ? ' · ' + toStudyYear(e.year) : '' }}</span>
        </div>
        <div class="exam-row-stats"><span class="stat graded">{{ e.graded_count }} / {{ e.codes_count }}</span></div>
      </div>
      <p *ngIf="!gradePickerExams().length" class="hint">לא נמצאו מבחנים.</p>
    </div>
    <div class="modal-actions">
      <button type="button" class="btn btn-secondary" (click)="gradePickerOpen.set(false)">סגירה</button>
    </div>
  </div>
</div>

<div class="exams-grid">
<!-- רשימת מבחנים -->
<div class="card">
<div class="section-title"> מבחנים</div>
<div class="exam-view-toggle">
  <button type="button" [class.active]="examView() === 'upcoming'" (click)="examView.set('upcoming')">קרובים וללא תאריך</button>
  <button type="button" [class.active]="examView() === 'recent'" (click)="examView.set('recent')">חודש אחרון</button>
</div>
<div class="exam-list">
<div *ngFor="let e of visibleExams()" class="exam-row" [class.selected]="selectedExam()?.id === e.id" (click)="selectExam(e)">
<div class="exam-row-info">
<strong>{{ e.name }}</strong>
<span *ngIf="e.subject">מקצוע: {{ e.subject }}</span>
<span>{{ e.exam_date || 'ללא תאריך' }}</span>
<span>{{ e.track || 'כל המסלולים' }}{{ e.year ? ' · ' + e.year : '' }} · {{ e.codes_count }} ברקודים</span>
</div>
<div class="exam-row-stats">
<span class="stat graded"> {{ e.graded_count }}</span>
<span class="stat avg" *ngIf="e.avg_grade != null">ממוצע {{ e.avg_grade }}</span>
<button class="icon-btn" (click)="goToEditor(e, $event)" title="עריכת שאלות"> ✏️</button>
<button class="icon-btn" (click)="goToPrint(e, $event)" title="הדפסה לכיתה">🖨</button>
<button *ngIf="canEnterGrades()" class="icon-btn" (click)="goToGrades(e, $event)" title="הזנת ציונים ידנית">📝</button>
<button class="icon-btn" [class.kiosk-open]="e.open_registration" (click)="toggleKioskRegistration(e, $event)" [title]="e.open_registration ? 'סגירת הרשמה מהקיוסק' : 'פתיחת הרשמה מהקיוסק'">{{ e.open_registration ? '🟢 הרשמה בקיוסק' : '⚪ פתיחה לקיוסק' }}</button>
<button class="del-btn" (click)="deleteExam(e, $event)" title="מחיקה"></button>
</div>
</div>
<div *ngIf="!visibleExams().length" class="empty-state">
<div class="empty-icon"></div>
<p *ngIf="examView() === 'upcoming'">אין מבחנים קרובים או מבחנים ללא תאריך.</p>
<p *ngIf="examView() === 'recent'">אין מבחנים מ-30 הימים האחרונים.</p>
</div>
</div>
</div>

<!-- יצירת מבחן — modal -->
<div *ngIf="creating()" class="modal-backdrop" (click)="creating.set(false)">
  <div class="modal-card" (click)="$event.stopPropagation()" style="width:min(500px,95vw)">
    <div class="modal-title">➕ מבחן חדש</div>
    <div class="form-group">
      <label>מקצוע (אופציונלי)</label>
      <input [(ngModel)]="newExam.subject" placeholder="לדוגמה: מתמטיקה">
    </div>
    <div class="form-group">
      <label>שם המבחן *</label>
      <input [(ngModel)]="newExam.name" placeholder="לדוגמה: מבחן עברית מחצית א'" (keyup.enter)="newExam.name.trim() && saveExam()" autofocus>
    </div>
    <div class="filter-mode-toggle" style="margin:8px 0 10px;">
      <button type="button" [class.active]="newExam.filterMode==='track'" (click)="newExam.filterMode='track'; newExam.parallel=''">לפי מסלול ושנה</button>
      <button type="button" [class.active]="newExam.filterMode==='class'" (click)="newExam.filterMode='class'; newExam.track=''; newExam.year=''">לפי כיתה (מקבילה)</button>
    </div>
    <div *ngIf="newExam.filterMode==='track'" class="form-row">
      <div class="form-group">
        <label>מסלול (אופציונלי)</label>
        <select [(ngModel)]="newExam.track">
          <option value="">כל המסלולים</option>
          <option *ngFor="let t of trackOptions()" [value]="t">{{ t }}</option>
        </select>
      </div>
      <div class="form-group">
        <label>שנה (אופציונלי)</label>
        <select [(ngModel)]="newExam.year">
          <option value="">כל השנים</option>
          <option *ngFor="let y of yearOptions()" [value]="y">{{ toStudyYear(y) }}</option>
        </select>
      </div>
    </div>
    <div *ngIf="newExam.filterMode==='class'" class="form-group">
      <label>כיתה (אופציונלי)</label>
      <select [(ngModel)]="newExam.parallel">
        <option value="">כל הכיתות</option>
        <option *ngFor="let c of classOptions()" [value]="c.parallel">{{ c.label }} ({{ c.count }} תלמידות)</option>
      </select>
    </div>
    <div class="form-group">
      <label>תאריך (אופציונלי)</label>
      <input type="date" [(ngModel)]="newExam.exam_date">
    </div>
    <label class="gantt-all-day-toggle"><input type="checkbox" [(ngModel)]="newExam.all_day"> כל היום</label>
    <div class="form-row" *ngIf="!newExam.all_day">
      <div class="form-group">
        <label>משעה</label>
        <input type="time" [(ngModel)]="newExam.start_time">
      </div>
      <div class="form-group">
        <label>עד שעה</label>
        <input type="time" [(ngModel)]="newExam.end_time">
      </div>
    </div>
    <p *ngIf="error()" class="hint" style="color:var(--danger); margin:0 0 8px;">{{ error() }}</p>
    <div class="modal-actions">
      <button type="button" class="btn btn-primary" [disabled]="saving()"
              [attr.aria-label]="saving() ? 'שומרת מבחן' : 'שמור מבחן'" (click)="saveExam()">
        <span *ngIf="saving()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        <ng-container *ngIf="!saving()">שמור מבחן</ng-container>
      </button>
      <button type="button" class="btn btn-secondary" (click)="creating.set(false); error.set('')">ביטול</button>
    </div>
  </div>
</div>

<!-- הודעות כלליות — מחוץ לבחירת מבחן -->
<p *ngIf="message() && !selectedExam()" class="hint" style="color:var(--primary); font-weight:600; margin-bottom:10px;">{{ message() }}</p>
<p *ngIf="error() && !selectedExam()" class="hint" style="color:var(--danger); font-weight:600; margin-bottom:10px;">{{ error() }}</p>

<!-- פרטים למבחן שנבחר -->
<div class="card" *ngIf="selectedExam()">
<div class="section-title">{{ selectedExam()?.name }}
<button *ngIf="canEnterGrades()" class="btn btn-ghost" (click)="goToGrades(selectedExam())" style="margin-right:auto; font-size:0.78rem; padding:4px 12px;">✎ הזנת ציונים ידנית</button>
<button class="btn btn-ghost" (click)="exportGradesCsv()" [style.margin-right]="canEnterGrades() ? '0' : 'auto'" style="font-size:0.78rem; padding:4px 12px;">ייצוא ציונים</button>
</div>
<p class="mode-desc">ברקודים נוצרו מראש לפי המסלול והשנה או הכיתה שנבחרו בעת יצירת המבחן. אין צורך להפיק אותם שוב.</p>

<p *ngIf="message()" class="hint" style="color:var(--primary); font-weight:600;">{{ message() }}</p>
<p *ngIf="error()" class="hint" style="color:var(--danger); font-weight:600;">{{ error() }}</p>
</div>

<div class="card" *ngIf="!selectedExam()">
<div class="empty-state">
<div class="empty-icon"></div>
<p>בחרי מבחן מהרשימה כדי להפיק ברקודים</p>
</div>
</div>

<!-- דשבורד ממוצעים -->
<div class="card" style="margin-top:20px;">
<div class="section-title"> סיכום ציונים</div>
<div class="stats-grid">
<div class="stats-col">
<h4>לפי מבחן</h4>
<table class="stats-table">
<thead><tr><th>מבחן</th><th>נבחנו</th><th>ממוצע</th></tr></thead>
<tbody>
<tr *ngFor="let e of upcomingExamStats()">
<td>{{ e.name }}</td>
<td>{{ e.graded_count }} / {{ e.codes_count }}</td>
<td [class.missing]="e.avg_grade == null">—</td>
<td *ngIf="e.avg_grade != null">{{ e.avg_grade }}</td>
</tr>
</tbody>
</table>
<p *ngIf="!upcomingExamStats().length" class="hint">אין נתונים למבחנים קרובים</p>
</div>
<div class="stats-col">
<h4>תלמידות שטרם נבחנו בכל המבחנים</h4>
<p class="hint">הסיכום כולל את כל המבחנים, גם מבחנים שהתקיימו.</p>
<div class="missing-list">
<div *ngFor="let s of missingStudents()" class="missing-row">
<strong>{{ s.name }}</strong>
<span>{{ s.track }}{{ s.year ? ' ' + toStudyYear(s.year) : '' }} · חסרות {{ s.missing }} בדיקות</span>
</div>
</div>
<p *ngIf="!missingStudents().length" class="hint"> כולן נבחנו!</p>
</div>
</div>
</div>

<!-- ניתוח ציונים גרפי למבחן שנבחר -->
<div class="card" *ngIf="selectedExam() && selectedExamStudents().length > 0" style="margin-top:20px;">
  <app-exam-analytics
    [students]="selectedExamStudents()"
    [examName]="selectedExam()?.name || ''">
  </app-exam-analytics>
</div>
`,
styles: [`
.header-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.picker-list { max-height: 50vh; margin-bottom: 10px; }
.exams-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: start; }
@media (max-width: 700px) { .exams-grid { grid-template-columns: 1fr; } }

.exam-list { display: flex; flex-direction: column; gap: 6px; max-height: 300px; overflow-y: auto; }
.exam-row {
display: flex; align-items: center; justify-content: space-between; gap: 10px;
padding: 10px 12px; border: 1.5px solid var(--border); border-radius: var(--radius-sm);
cursor: pointer; transition: all var(--transition);
&:hover { border-color: var(--primary); background: var(--primary-light); }
}
.exam-row.selected { border-color: var(--primary); background: var(--primary-light); }
.exam-row-info { flex: 1; strong { display: block; font-size: 0.9rem; } span { font-size: 0.75rem; color: var(--text-muted); } }
.exam-row-stats { display: flex; align-items: center; gap: 6px; font-size: 0.78rem; }
.stat { background: var(--surface-2); border-radius: 20px; padding: 3px 10px; font-weight: 700; }
.stat.graded { color: var(--primary); }
.del-btn { border: none; background: transparent; cursor: pointer; opacity: 0.5; &:hover { opacity: 1; } }
.icon-btn { border: none; background: transparent; cursor: pointer; font-size: 1rem; opacity: 0.7; &:hover { opacity: 1; } }

.exam-view-toggle { display: flex; gap: 6px; margin-bottom: 10px;
  button { flex: 1; padding: 6px 10px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); font: inherit; font-size: 0.8rem; font-weight: 600; cursor: pointer;
    &.active { border-color: var(--primary); color: var(--primary); background: var(--primary-light); } } }

.filter-mode-toggle { display:flex; gap:6px;
  button { flex:1; padding:7px 12px; border:1.5px solid var(--border); border-radius:var(--radius-sm); background:var(--surface); font:inherit; font-size:0.82rem; font-weight:700; cursor:pointer;
    &.active { border-color:var(--primary); color:var(--primary); background:var(--primary-light); } } }

.new-exam { border-radius: var(--radius-sm); padding: 14px; }
.form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.form-group { display: flex; flex-direction: column; gap: 4px; margin-bottom: 10px;
label { font-size: 0.8rem; font-weight: 600; color: var(--text-muted); }
input, select { height: 38px; padding: 0 12px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); font: inherit; background: var(--surface); }
}

.mode-toggle { display: flex; gap: 6px;
button { flex: 1; padding: 9px 12px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); font: inherit; font-weight: 600; cursor: pointer; font-size: 0.83rem;
&.active { border-color: var(--primary); color: var(--primary); background: var(--primary-light); } }
}
.mode-desc { font-size: 0.83rem; color: var(--text-muted); line-height: 1.6; margin-bottom: 12px; }

.student-results { display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow-y: auto; }
.student-result-row { padding: 9px 12px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); cursor: pointer;
strong { display: block; font-size: 0.88rem; } span { font-size: 0.75rem; color: var(--text-muted); }
&:hover { border-color: var(--primary); background: var(--primary-light); } }

.hint { font-size: 0.8rem; color: var(--text-muted); margin-top: 10px; line-height: 1.5; }

.stats-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; }
@media (max-width: 700px) { .stats-grid { grid-template-columns: 1fr; } }
.stats-col h4 { font-size: 0.9rem; margin-bottom: 10px; color: var(--text); }
.stats-table { width: 100%; font-size: 0.83rem; border-collapse: collapse;
th { text-align: right; color: var(--text-muted); font-size: 0.75rem; padding: 6px 8px; border-bottom: 1.5px solid var(--border); }
td { padding: 7px 8px; border-bottom: 1px solid var(--border); }
td.missing { color: var(--text-light); } }
.missing-list { display: flex; flex-direction: column; gap: 4px; max-height: 260px; overflow-y: auto; }
.missing-row { padding: 8px 12px; background: var(--surface-2); border-radius: var(--radius-sm); font-size: 0.83rem;
strong { display: block; } span { font-size: 0.75rem; color: var(--text-muted); } }
`]
})
export class ExamsComponent implements OnInit {
exams = signal<any[]>([]);
selectedExam = signal<any | null>(null);
selectedExamStudents = signal<any[]>([]);
stats = signal<{ byStudent: any[]; byExam: any[] } | null>(null);
creating = signal(false);
saving = signal(false);
printMode = signal<'class' | 'personal'>('class');
message = signal('');
error = signal('');
examView = signal<'upcoming' | 'recent'>('upcoming');

newExam: { name: string; subject: string; track: string; year: string; exam_date: string; start_time: string; end_time: string; all_day: boolean; filterMode: 'track' | 'class'; parallel: string } = { name: '', subject: '', track: '', year: '', exam_date: '', start_time: '08:00', end_time: '09:00', all_day: false, filterMode: 'track', parallel: '' };
classForm: { track: string | null; year: string | null; parallel: string | null; filterMode: 'track' | 'class' } = { track: null, year: null, parallel: null, filterMode: 'track' };
studentQuery = '';
studentResults = signal<any[]>([]);
private allStudents = signal<any[]>([]);
private allClasses = signal<{ parallel: string; label: string; count: number }[]>([]);

toStudyYear = toStudyYear;

gradePickerOpen = signal(false);
gradePickerQuery = '';

constructor(private api: ApiService, private auth: AuthService, private route: ActivatedRoute, private router: Router) { }

canEnterGrades() { return this.auth.hasPermission('grades'); }

openGradePicker() {
  this.gradePickerQuery = '';
  this.gradePickerOpen.set(true);
}

gradePickerExams() {
  const q = this.gradePickerQuery.trim();
  return [...this.exams()]
    .filter(e => nameMatches([e.name, e.subject, e.track, e.exam_date].filter(Boolean).join(' '), q))
    .sort((a, b) => String(b.exam_date || '').localeCompare(String(a.exam_date || '')));
}

goToGrades(exam: any, event?: Event) {
  event?.stopPropagation();
  if (!exam) return;
  this.gradePickerOpen.set(false);
  this.router.navigate(['/exams', exam.id, 'grades']);
}

ngOnInit() {
this.api.getStudents().subscribe(s => {
this.allStudents.set(s);
this.handleDeepLink();
});
this.api.getStudentClasses().subscribe((c: { parallel: string; label: string; count: number }[]) => this.allClasses.set(c));
this.loadExams();
}

// נחיתה מהלוח השנתי (?exam=ID&print=1): פותח את המבחן עם המסלול והשנה ממולאים ומדפיס
private handleDeepLink() {
const examId = Number(this.route.snapshot.queryParamMap.get('exam'));
if (!examId) return;
const print = this.route.snapshot.queryParamMap.get('print') === '1';
this.api.getExams().subscribe(exams => {
const exam = exams.find(e => e.id === examId);
if (!exam) return;
this.exams.set(exams);
this.selectedExam.set(exam);
this.classForm = { track: exam.track || null, year: exam.year || null, parallel: null, filterMode: 'track' };
if (print) {
this.generateClass();
this.router.navigate([], { queryParams: { exam: null, print: null }, queryParamsHandling: 'merge' });
}
});
}

loadExams() {
this.api.getExams().subscribe(exams => {
this.exams.set(exams);
const sel = this.selectedExam();
if (sel) {
const updated = exams.find(e => e.id === sel.id);
if (updated) this.selectedExam.set(updated);
}
});
this.loadStats();
}

loadStats() {
this.api.getExamStats().subscribe(stats => this.stats.set(stats));
}

upcomingExams() {
  const now = new Date();
  return this.exams().filter(exam => isUpcomingExam(exam.exam_date, now));
}

recentExams() {
  const now = new Date();
  const monthAgo = new Date(now);
  monthAgo.setDate(monthAgo.getDate() - 30);
  return this.exams().filter(exam => {
    if (!exam.exam_date) return false;
    const d = new Date(exam.exam_date);
    return d >= monthAgo && d < now;
  });
}

visibleExams() {
  return this.examView() === 'recent' ? this.recentExams() : this.upcomingExams();
}

upcomingExamStats() {
  const upcomingIds = new Set(this.upcomingExams().map(exam => exam.id));
  return (this.stats()?.byExam || []).filter(exam => upcomingIds.has(exam.id));
}

trackOptions(): string[] {
  // מסלולים מהתלמידות בפועל (טבלת tracks יכולה להיות ריקה), מסונן מערכי התמחות
  return collectTrackNames(this.allStudents().map(s => s.track))
    .filter(t => !/התמחות/i.test(t));
}

yearOptions(): string[] {
// דה-דופליקציה לפי שם השנה המוצג (למשל 'א' שמופיעה בשני פורמטים בDB)
const seen = new Map<string, string>();
for (const y of this.allStudents().map(s => s.year).filter(Boolean)) {
const label = toStudyYear(y);
if (!seen.has(label)) seen.set(label, y);
}
return [...seen.values()];
}

// כיתות (מקבילות) ייחודיות — מהשרת
classOptions(): { parallel: string; label: string; count: number }[] {
  return this.allClasses();
}

openNewExam() {
this.newExam = { name: '', subject: '', track: '', year: '', exam_date: '', start_time: '08:00', end_time: '09:00', all_day: false, filterMode: 'track', parallel: '' };
this.error.set('');
this.creating.set(true);
}

saveExam() {
if (!this.newExam.name.trim()) {
  this.error.set('יש להזין שם למבחן');
  return;
}
this.error.set('');
this.saving.set(true);
const examData: any = {
name: this.newExam.name.trim(),
subject: this.newExam.subject.trim() || undefined,
exam_date: this.newExam.exam_date || undefined,
start_time: this.newExam.all_day ? undefined : this.newExam.start_time,
end_time: this.newExam.all_day ? undefined : this.newExam.end_time
};
if (this.newExam.filterMode === 'class') {
examData.parallel = this.newExam.parallel || undefined;
} else {
examData.track = this.newExam.track.trim() || undefined;
examData.year = this.newExam.year.trim() || undefined;
}
this.api.createExam(examData).subscribe({
next: (result) => {
const codeParams: any = {};
if (this.newExam.filterMode === 'class' && examData.parallel) {
  codeParams.parallel = examData.parallel;
} else if (this.newExam.filterMode !== 'class') {
  if (examData.track) codeParams.track = examData.track;
  if (examData.year)  codeParams.year  = examData.year;
}
this.api.generateExamCodes(result.id, codeParams).subscribe({
next: (r) => {
  this.saving.set(false);
  this.creating.set(false);
  this.message.set(`המבחן נשמר ונוצרו ברקודים ל-${r.created} תלמידות.`);
  this.loadExams();
},
error: (e) => {
  this.saving.set(false);
  this.creating.set(false);
  this.message.set('המבחן נשמר בהצלחה.');
  this.error.set(e.error?.error || 'יצירת הברקודים נכשלה');
  this.loadExams();
}
});
},
error: (e) => {
  this.saving.set(false);
  this.error.set(e.error?.error || 'שמירה נכשלה');
}
});
}

toggleKioskRegistration(e: any, ev: Event) {
ev.stopPropagation();
const open = !e.open_registration;
this.api.setExamRegistrationOpen(e.id, open).subscribe(() => {
e.open_registration = open ? 1 : 0;
});
}

deleteExam(e: any, ev: Event) {
ev.stopPropagation();
if (!confirm(`למחוק את המבחן "${e.name}" ואת כל הברקודים והציונים שלו?`)) return;
this.api.deleteExam(e.id).subscribe(() => {
if (this.selectedExam()?.id === e.id) this.selectedExam.set(null);
this.loadExams();
});
}

selectExam(e: any) {
this.selectedExam.set(e);
this.message.set('');
this.error.set('');
// Load full exam data for analytics
this.api.getExam(e.id).subscribe(data => {
  this.selectedExamStudents.set(data.students || []);
});
}

goToEditor(e: any, ev: Event) {
  ev.stopPropagation();
  this.router.navigate(['/exams', e.id, 'edit']);
}

goToPrint(e: any, ev: Event) {
  ev.stopPropagation();
  this.router.navigate(['/exams', e.id, 'print']);
}

missingStudents() {
  return (this.stats()?.byStudent || []).filter(s => s.missing > 0);
}

exportGradesCsv() {
  const exam = this.selectedExam();
  if (!exam) return;
  this.api.getExam(exam.id).subscribe((data: any) => {
    const rows = [['תעודת זהות', 'שם', 'ציון', 'תאריך רישום']];
    for (const s of data.students || []) {
      rows.push([s.id_number, s.name, s.grade != null ? String(s.grade) : '', s.graded_at || '']);
    }
    // BOM כדי שהאקסל יזה UTF-8 ויציג עברית תקין
    const csv = '\uFEFF' + rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ציונים - ${exam.name}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  });
}

searchStudents() {
const q = this.studentQuery.trim();
if (q.length < 1) { this.studentResults.set([]); return; }
this.api.getStudents(q).subscribe(list => this.studentResults.set(list.slice(0, 8)));
}

generateClass() {
this.error.set('');
this.message.set('');
const payload: any = {};
if (this.classForm.filterMode === 'class') {
  payload.parallel = this.classForm.parallel || undefined;
} else {
  payload.track = this.classForm.track || undefined;
  payload.year = this.classForm.year || undefined;
}
this.api.generateExamCodes(this.selectedExam()!.id, payload).subscribe({
next: (r) => {
this.message.set(`הופקו ברקודים ל-${r.created} תלמידות. פותח חלון הדפסה...`);
this.printClassCodes(this.selectedExam()!.name);
this.loadExams();
const exam = this.selectedExam();
if (exam) this.api.getExam(exam.id).subscribe(data => this.selectedExamStudents.set(data.students || []));
},
error: (e) => this.error.set(e.error?.error || 'הפקה נכשלה')
});
}

generatePersonal(s: any) {
this.error.set('');
this.message.set('');
this.api.generateExamCodes(this.selectedExam()!.id, { id_number: s.id_number }).subscribe({
next: () => {
// מדפיסים דף עם ברקוד לכל מבחן של התלמידה
this.api.getStudentExams(s.id_number).subscribe(all => {
this.printPersonalSheet(s, all.filter(x => x.exam_id === this.selectedExam()!.id || true));
});
this.loadExams();
},
error: (e) => this.error.set(e.error?.error || 'הפקה נכשלה')
});
}

printClassCodes(examName: string) {
this.api.getExam(this.selectedExam()!.id).subscribe(exam => {
const base = window.location.origin;
printA4LabelSheet(exam.students.map((student: any) => ({
title: student.name,
subtitle: examName,
code: student.code,
barcodeUrl: `${base}/api/exam-codes/${encodeURIComponent(student.code)}/barcode`,
})), `מדבקות ברקוד — ${examName}`);
});
}

printPersonalSheet(s: any, exams: any[]) {
const base = window.location.origin;
printA4LabelSheet(exams.map((exam: any) => ({
title: exam.exam_name,
subtitle: s.name,
code: exam.code,
barcodeUrl: `${base}/api/exam-codes/${encodeURIComponent(exam.code)}/barcode`,
})), `מדבקות ברקוד — ${s.name}`);
}
}
