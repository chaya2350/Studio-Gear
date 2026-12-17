import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterModule } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { toStudyYear } from './study-year';

@Component({
  selector: 'app-approval-request-form',
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
<div class="page-header">
  <div>
    <h1>הגשת בקשת אישור</h1>
    <p class="subtitle">בחרי תלמידה וסוג אישור — הבקשה תועבר לאישור המזכירות</p>
  </div>
  <a routerLink="/approvals/workflow" class="btn btn-secondary">← חזרה לרשימה</a>
</div>

<div class="form-grid">
  <!-- Left column: Form -->
  <div class="card form-card">
    <!-- Step 1: Select approval type -->
    <div class="step">
      <div class="step-header">
        <span class="step-num">1</span>
        <h3>סוג האישור</h3>
      </div>
      <div class="type-grid">
        <button *ngFor="let t of approvalTypes()" type="button"
          class="type-option" [class.selected]="selectedType()?.id === t.id"
          (click)="selectType(t)">
          <span class="type-name">{{ t.name }}</span>
          <span class="type-kind">{{ t.type === 'single' ? 'אישור אישי' : 'אישור קבוצתי' }}</span>
        </button>
      </div>
      <div *ngIf="!approvalTypes().length" class="empty-hint">אין סוגי אישורים מוגדרים במערכת.</div>
    </div>

    <!-- Step 2: Select student -->
    <div class="step" *ngIf="selectedType()">
      <div class="step-header">
        <span class="step-num">2</span>
        <h3>תלמידה</h3>
      </div>

      <div class="student-search">
        <input type="text" [(ngModel)]="studentQ" (input)="onStudentSearch()"
          placeholder="חיפוש לפי שם או ת.ז..." class="search-input">
      </div>

      <div *ngIf="studentSuggestions().length" class="suggestions-list">
        <button *ngFor="let s of studentSuggestions()" type="button"
          class="suggestion-item" (click)="selectStudent(s)">
          <strong>{{ s.name }}</strong>
          <span>{{ s.id_number }} · {{ s.track }}{{ toStudyYear(s.year) ? ' ' + toStudyYear(s.year) : '' }}</span>
        </button>
      </div>

      <div *ngIf="selectedStudent()" class="selected-student">
        <div class="student-avatar">👩‍🎓</div>
        <div class="student-info">
          <strong>{{ selectedStudent()!.name }}</strong>
          <span>{{ selectedStudent()!.id_number }}</span>
          <span>{{ selectedStudent()!.track }}{{ toStudyYear(selectedStudent()!.year) ? ' · ' + toStudyYear(selectedStudent()!.year) : '' }}</span>
        </div>
        <button type="button" class="clear-btn" (click)="clearStudent()">✕</button>
      </div>
    </div>

    <!-- Step 3: Note & Options -->
    <div class="step" *ngIf="selectedType() && selectedStudent()">
      <div class="step-header">
        <span class="step-num">3</span>
        <h3>פרטים נוספים</h3>
      </div>

      <label class="field">
        <span>סיבת הבקשה / הערה (אופציונלי)</span>
        <textarea [(ngModel)]="note" rows="3" placeholder="הוסיפי הסבר קצר..." maxlength="500"></textarea>
        <small>{{ note.length }}/500</small>
      </label>

      <label class="checkbox-row">
        <input type="checkbox" [(ngModel)]="requiresPrincipal">
        <span>הבקשה מחייבת גם אישור מנהלת (מעבר למזכירות)</span>
      </label>
    </div>

    <!-- Submit -->
    <div class="form-footer" *ngIf="selectedType() && selectedStudent()">
      <button class="btn btn-primary btn-large" (click)="submit()" [disabled]="submitting()">
        @if (submitting()) { מגישה בקשה... }
        @else { הגשת בקשה לאישור {{ selectedType()!.name }} }
      </button>
      <p *ngIf="errorMsg()" class="error-msg">{{ errorMsg() }}</p>
    </div>
  </div>

  <!-- Right column: Preview -->
  <div class="card preview-card" *ngIf="selectedType()">
    <div class="preview-header">
      <h3>תצוגה מקדימה</h3>
      <span class="preview-type">{{ selectedType()!.name }}</span>
    </div>
    <div class="doc-preview">
      <div class="doc-watermark"></div>
      <div class="doc-content">
        <div class="doc-top">
          <div class="doc-bsd">בס"ד</div>
          <div class="doc-date">{{ todayStr }}</div>
        </div>
        <div class="doc-title">{{ selectedType()!.name }}</div>
        <div class="doc-body" [innerHTML]="previewHtml()"></div>
        <div class="doc-sig">
          <div class="sig-name" *ngFor="let signer of selectedType()!.signers || []">{{ signer.title }}</div>
        </div>
      </div>
    </div>

    <div class="workflow-info">
      <h4>זרימת העבודה</h4>
      <div class="workflow-steps">
        <div class="wf-step done">
          <span class="wf-dot">✓</span>
          <span>הגשת הבקשה</span>
        </div>
        <div class="wf-arrow">↓</div>
        <div class="wf-step">
          <span class="wf-dot">2</span>
          <span>סקירה על ידי מזכירות</span>
        </div>
        <div class="wf-arrow" *ngIf="requiresPrincipal">↓</div>
        <div class="wf-step" *ngIf="requiresPrincipal">
          <span class="wf-dot">3</span>
          <span>אישור מנהלת</span>
        </div>
        <div class="wf-arrow">↓</div>
        <div class="wf-step">
          <span class="wf-dot">{{ requiresPrincipal ? '4' : '3' }}</span>
          <span>הפקה והדפסה</span>
        </div>
      </div>
    </div>
  </div>
</div>
  `,
  styles: [`
.page-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 24px; }
.page-header h1 { font-size: 1.8rem; margin: 0 0 4px; }
.subtitle { color: var(--text-muted); font-size: 0.9rem; margin: 0; }

.form-grid { display: grid; grid-template-columns: 1fr 400px; gap: 20px; align-items: start; }
@media (max-width: 900px) { .form-grid { grid-template-columns: 1fr; } }

.form-card { padding: 24px; }
.preview-card { padding: 20px; position: sticky; top: 16px; }

.step { margin-bottom: 28px; padding-bottom: 24px; border-bottom: 1px solid var(--border); }
.step:last-child { border-bottom: none; }
.step-header { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
.step-num {
  width: 28px; height: 28px; border-radius: 50%; background: var(--primary);
  color: white; display: flex; align-items: center; justify-content: center;
  font-weight: 800; font-size: 0.85rem; flex-shrink: 0;
}
.step-header h3 { margin: 0; font-size: 1rem; }

.type-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 10px; }
.type-option {
  padding: 14px; border: 2px solid var(--border); border-radius: 10px; background: var(--surface);
  cursor: pointer; text-align: right; transition: all 0.15s; font: inherit;
  display: flex; flex-direction: column; gap: 4px;
}
.type-option:hover { border-color: var(--primary); background: var(--primary-light); }
.type-option.selected { border-color: var(--primary); background: var(--primary-light); }
.type-name { font-weight: 700; font-size: 0.95rem; }
.type-kind { font-size: 0.75rem; color: var(--text-muted); }

.student-search { margin-bottom: 10px; }
.search-input {
  width: 100%; border: 1.5px solid var(--border); border-radius: 8px; padding: 10px 14px;
  font: inherit; font-size: 0.95rem; background: var(--surface-2);
}
.suggestions-list { display: flex; flex-direction: column; gap: 6px; margin-bottom: 10px; max-height: 220px; overflow-y: auto; }
.suggestion-item {
  text-align: right; border: 1px solid var(--border); background: var(--surface); border-radius: 8px;
  padding: 10px 12px; cursor: pointer; display: flex; flex-direction: column; gap: 2px; font: inherit;
}
.suggestion-item:hover { border-color: var(--primary); background: var(--primary-light); }
.suggestion-item strong { font-size: 0.9rem; }
.suggestion-item span { font-size: 0.75rem; color: var(--text-muted); }

.selected-student {
  display: flex; align-items: center; gap: 12px; padding: 12px 14px;
  border: 2px solid var(--primary); background: var(--primary-light); border-radius: 10px;
}
.student-avatar { font-size: 2rem; }
.student-info { flex: 1; display: flex; flex-direction: column; gap: 2px; }
.student-info strong { font-size: 0.95rem; }
.student-info span { font-size: 0.8rem; color: var(--text-muted); }
.clear-btn { background: none; border: none; font-size: 1.1rem; cursor: pointer; color: var(--text-muted); padding: 4px; }

.field { display: grid; gap: 6px; margin-bottom: 14px; }
.field span { font-size: 0.82rem; font-weight: 700; color: var(--text-muted); }
.field textarea {
  border: 1.5px solid var(--border); border-radius: 8px; padding: 10px 12px;
  font: inherit; background: var(--surface-2); resize: vertical;
}
.field small { text-align: left; color: var(--text-muted); font-size: 0.75rem; }
.checkbox-row { display: flex; align-items: center; gap: 10px; font-size: 0.9rem; cursor: pointer; }
.checkbox-row input { width: 16px; height: 16px; }
.empty-hint { color: var(--text-muted); font-size: 0.9rem; padding: 10px; }

.form-footer { margin-top: 20px; }
.btn-large { width: 100%; padding: 14px; font-size: 1rem; }
.error-msg { color: #ef4444; font-size: 0.85rem; margin-top: 8px; text-align: center; }

/* Preview */
.preview-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 14px; }
.preview-header h3 { margin: 0; font-size: 1rem; }
.preview-type { font-size: 0.8rem; color: var(--text-muted); }
.doc-preview {
  position: relative; background: white; border: 1px solid var(--border);
  border-radius: 8px; padding: 16px 18px 12px; overflow: hidden; min-height: 220px;
}
.doc-watermark {
  position: absolute; left: 0; top: 0; bottom: 0; width: 12px;
  background: linear-gradient(180deg, #f0ece8 0%, #d4c8bc 30%, #b8a898 60%, #d4c8bc 80%, #f0ece8 100%);
  opacity: 0.6;
}
.doc-content { position: relative; z-index: 1; }
.doc-top { display: flex; justify-content: space-between; margin-bottom: 10px; font-size: 0.72rem; color: #555; }
.doc-bsd { font-weight: 700; color: #333; }
.doc-title { font-size: 1rem; font-weight: 900; text-align: center; margin-bottom: 10px; }
.doc-body { font-size: 0.78rem; line-height: 1.6; color: #1a1a1a; }
.doc-body p { margin: 0 0 2px; }
.doc-sig { margin-top: 20px; text-align: center; }
.sig-name { font-size: 0.72rem; color: #555; border-top: 1px solid #ccc; display: inline-block; padding-top: 4px; min-width: 80px; margin: 0 6px; }

.workflow-info { margin-top: 18px; }
.workflow-info h4 { font-size: 0.9rem; margin: 0 0 12px; color: var(--text-muted); }
.workflow-steps { display: flex; flex-direction: column; gap: 2px; }
.wf-step { display: flex; align-items: center; gap: 10px; font-size: 0.85rem; }
.wf-dot {
  width: 24px; height: 24px; border-radius: 50%; background: var(--primary-light);
  color: var(--primary); display: flex; align-items: center; justify-content: center;
  font-size: 0.75rem; font-weight: 800; flex-shrink: 0; border: 1.5px solid var(--primary);
}
.wf-step.done .wf-dot { background: var(--primary); color: white; }
.wf-arrow { margin-inline-start: 10px; color: var(--text-muted); font-size: 0.75rem; }
  `]
})
export class ApprovalRequestFormComponent implements OnInit {
  readonly toStudyYear = toStudyYear;
  readonly todayStr = new Date().toLocaleDateString('he-IL');

  approvalTypes = signal<any[]>([]);
  selectedType = signal<any | null>(null);
  selectedStudent = signal<any | null>(null);
  studentSuggestions = signal<any[]>([]);
  studentQ = '';
  note = '';
  requiresPrincipal = false;
  submitting = signal(false);
  errorMsg = signal<string | null>(null);

  private searchTimer: any;

  constructor(private api: ApiService, public auth: AuthService, private router: Router) {}

  ngOnInit() {
    this.api.getApprovalTypes().subscribe(t => this.approvalTypes.set(t));
  }

  selectType(t: any) { this.selectedType.set(t); }

  onStudentSearch() {
    clearTimeout(this.searchTimer);
    const q = this.studentQ.trim();
    if (!q) { this.studentSuggestions.set([]); return; }
    this.searchTimer = setTimeout(() => {
      this.api.getStudents(q).subscribe(s => this.studentSuggestions.set(s.slice(0, 8)));
    }, 300);
  }

  selectStudent(s: any) {
    this.selectedStudent.set(s);
    this.studentQ = s.name;
    this.studentSuggestions.set([]);
  }

  clearStudent() {
    this.selectedStudent.set(null);
    this.studentQ = '';
    this.studentSuggestions.set([]);
  }

  previewHtml(): string {
    const s = this.selectedStudent();
    const t = this.selectedType();
    if (!t) return '';
    const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
    );
    const studyYear = toStudyYear(s?.year);
    const track = `${s?.track || '___'}${studyYear ? ' ' + studyYear : ''}`;
    return esc(t.template || '')
      .replace(/\{\{שם\}\}/g, `<strong>${esc(s?.name || 'שם התלמידה')}</strong>`)
      .replace(/\{\{תז\}\}/g, `<strong>${esc(s?.id_number || '000000000')}</strong>`)
      .replace(/\{\{שנה\}\}/g, esc(new Date().getFullYear()))
      .replace(/\{\{מסלול\}\}/g, esc(track))
      .replace(/\{\{תאריך לידה\}\}/g, esc(s?.birth_date || '___'))
      .replace(/\{\{כתובת\}\}/g, esc(s?.address || '___'))
      .split('\n')
      .map(l => l.trim() ? `<p>${l}</p>` : '<p class="ap-spacer"></p>')
      .join('');
  }

  submit() {
    const type = this.selectedType();
    const student = this.selectedStudent();
    if (!type || !student) return;
    this.submitting.set(true);
    this.errorMsg.set(null);
    this.api.createApprovalRequest({
      approval_type_id: type.id,
      student_id_number: student.id_number,
      requester_note: this.note,
      requires_principal: this.requiresPrincipal
    }).subscribe({
      next: () => {
        this.submitting.set(false);
        this.router.navigate(['/approvals/workflow']);
      },
      error: err => {
        this.submitting.set(false);
        this.errorMsg.set(err.error?.error || 'שגיאה בהגשת הבקשה');
      }
    });
  }
}
