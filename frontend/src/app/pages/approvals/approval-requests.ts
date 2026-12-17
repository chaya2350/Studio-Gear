import { Component, OnDestroy, OnInit, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { formatHebrewDate } from './hebrew-date';
import { toStudyYear } from './study-year';
import { printApprovalDocument } from './print-document';
import { approvalBackgroundUrl, signaturesHtml, SIGNATURES_PRINT_CSS } from './approval-print-assets';
import { ApprovalDocPreviewComponent } from './approval-doc-preview';

function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!
  );
}

type TabType = 'pending' | 'approved' | 'rejected' | 'issued' | 'all';

@Component({
  selector: 'app-approval-requests',
  imports: [CommonModule, FormsModule, RouterModule, ApprovalDocPreviewComponent],
  template: `
<div class="page-header">
  <div>
    <h1>{{ canReview() ? 'בקשות שהגיעו לטיפול' : 'בקשות אישורים' }}</h1>
    <p class="subtitle" *ngIf="canReview()">כאן מופיעות בקשות האישורים שהוגשו. מאשרים או דוחים בקשה, ואחרי האישור מפיקים ומדפיסים אותה.</p>
    <p class="subtitle" *ngIf="!canReview()">כאן רואים את הבקשות שהגשת ואת המצב של כל אחת.</p>
    <div class="flow-steps" aria-label="שלבי הטיפול בבקשה">
      <span>הבקשה מוגשת</span><span class="flow-arrow">←</span>
      <span>אישור או דחייה</span><span class="flow-arrow">←</span>
      <span>הפקה והדפסה</span>
    </div>
  </div>
  <div class="header-actions">
    <a *ngIf="canSubmit()" routerLink="/approvals/request" class="btn" [class.btn-primary]="!canReview()" [class.btn-secondary]="canReview()">
      ➕ {{ canReview() ? 'הגשת בקשה בשם תלמידה' : 'בקשת אישור חדשה' }}
    </a>
  </div>
</div>

<!-- Stats -->
<div class="stats-row">
  <button class="stat-card" [class.active]="tab() === 'pending'" (click)="setTab('pending')">
    <span class="stat-num pending">{{ stats().pending }}</span>
    <span class="stat-label">{{ canReview() ? 'ממתינות לטיפול' : 'ממתינות' }}</span>
  </button>
  <button class="stat-card" [class.active]="tab() === 'approved'" (click)="setTab('approved')">
    <span class="stat-num approved">{{ stats().approved }}</span>
    <span class="stat-label">{{ canReview() ? 'אושרו, ממתינות להפקה' : 'אושרו' }}</span>
  </button>
  <button class="stat-card" [class.active]="tab() === 'rejected'" (click)="setTab('rejected')">
    <span class="stat-num rejected">{{ stats().rejected }}</span>
    <span class="stat-label">נדחו</span>
  </button>
  <button class="stat-card" [class.active]="tab() === 'issued'" (click)="setTab('issued')">
    <span class="stat-num issued">{{ stats().issued }}</span>
    <span class="stat-label">הופקו</span>
  </button>
  <button class="stat-card" [class.active]="tab() === 'all'" (click)="setTab('all')">
    <span class="stat-num all">{{ (stats().pending + stats().approved + stats().rejected + stats().issued) }}</span>
    <span class="stat-label">הכל</span>
  </button>
</div>

<!-- Filters -->
<div class="filters card" *ngIf="canReview()">
  <div class="filter-row">
    <label class="field">
      <span>סוג אישור</span>
      <select [(ngModel)]="filterTypeId" (change)="load()">
        <option value="">כל הסוגים</option>
        <option *ngFor="let t of approvalTypes()" [value]="t.id">{{ t.name }}</option>
      </select>
    </label>
    <label class="field">
      <span>חיפוש תלמידה</span>
      <input type="text" [(ngModel)]="filterStudent" placeholder="שם או ת.ז..." (input)="onSearchInput()">
    </label>
  </div>
</div>

<!-- Loading -->
<div *ngIf="loading()" class="loading-state">
  <span class="loading-dots"><i></i><i></i><i></i></span>
</div>

<!-- Empty state -->
<div *ngIf="!loading() && !requests().length" class="empty-state card">
  <div class="empty-icon">📋</div>
  <p>
    @switch (tab()) {
      @case ('pending') { אין בקשות שממתינות לטיפול }
      @case ('approved') { אין בקשות מאושרות }
      @case ('rejected') { אין בקשות שנדחו }
      @case ('issued') { אין אישורים שהופקו }
      @default { אין בקשות }
    }
  </p>
  <p *ngIf="canReview()" class="empty-hint">בקשה חדשה שתוגש תופיע כאן, והמספר ליד "אישורים" בתפריט יתעדכן.</p>
  <a *ngIf="canSubmit() && !canReview()" routerLink="/approvals/request" class="btn btn-primary">הגשת בקשה ראשונה</a>
</div>

<!-- Requests List -->
<div class="requests-list" *ngIf="!loading() && requests().length">
  <div *ngFor="let req of requests()" class="request-card card">
    <div class="request-header">
      <div class="request-info">
        <span class="status-badge" [class]="'status-' + req.status">
          {{ statusLabel(req.status) }}
        </span>
        <strong class="student-name">{{ req.student_name }}</strong>
        <span class="student-meta">{{ req.student_id_number }} · {{ req.student_track }}{{ toStudyYear(req.student_year) ? ' ' + toStudyYear(req.student_year) : '' }}</span>
      </div>
      <div class="request-type-badge">
        <span>{{ docTitle(req) }}<span *ngIf="req.custom_body || req.custom_title" class="edited-badge">נערך</span></span>
        <span class="request-date">{{ formatDate(req.created_at) }}</span>
      </div>
    </div>

    <div class="requested-type" *ngIf="req.requested_type">
      <div>
        <span class="note-label">האישור שהתבקש (אחר):</span>
        <span class="note-text">{{ req.requested_type }}</span>
      </div>
      <button *ngIf="canManageTypes() && req.approval_type_kind === 'other' && canEdit(req)" class="btn btn-primary btn-sm" (click)="openNewType(req)">
        ➕ יצירת סוג אישור חדש לפי הבקשה
      </button>
      <span *ngIf="req.approval_type_kind !== 'other'" class="type-linked">שויך לסוג "{{ req.approval_type_name }}"</span>
    </div>

    <div class="request-body" *ngIf="req.requester_note">
      <span class="note-label">הערת מגישה:</span>
      <span class="note-text">{{ req.requester_note }}</span>
    </div>

    <div class="reviewer-note" *ngIf="req.reviewer_note">
      <span class="note-label">הערת בודקת:</span>
      <span class="note-text">{{ req.reviewer_note }}</span>
      <span class="reviewer-name">— {{ req.reviewer_name }}</span>
    </div>

    <div class="request-actions">
      <!-- Staff actions: review pending -->
      <ng-container *ngIf="canReview() && req.status === 'pending'">
        <button class="btn btn-primary btn-sm" (click)="openReview(req, 'approved')">
          ✓ אשר
        </button>
        <button class="btn btn-secondary btn-sm" (click)="openReview(req, 'rejected')">
          ✗ דחה
        </button>
      </ng-container>

      <!-- Staff actions: issue approved -->
      <ng-container *ngIf="canReview() && req.status === 'approved'">
        <button class="btn btn-primary btn-sm" (click)="printAndIssue(req)">
          🖨️ הפק ונדפס
        </button>
      </ng-container>

      <!-- Edit the document before it is issued -->
      <button *ngIf="canReview() && canEdit(req)" class="btn btn-secondary btn-sm" (click)="openEdit(req)">
        ✏️ עריכת האישור
      </button>

      <!-- View detail -->
      <button class="btn btn-secondary btn-sm" (click)="toggleDetail(req.id)">
        {{ expandedId() === req.id ? '▲ סגור' : '▼ פרטים' }}
      </button>

      <!-- Delete (admin only) -->
      <button *ngIf="isAdmin()" class="btn btn-danger btn-sm" (click)="deleteRequest(req.id)">
        🗑️
      </button>
    </div>

    <!-- Expanded detail -->
    <div *ngIf="expandedId() === req.id" class="request-detail">
      <app-approval-doc-preview [type]="typeFor(req)" [title]="docTitle(req)" [bodyHtml]="renderTemplate(req)"></app-approval-doc-preview>
      <div class="detail-timeline">
        <div class="timeline-item">
          <span class="tl-dot created"></span>
          <span>הוגשה {{ formatDate(req.created_at) }}</span>
        </div>
        <div *ngIf="req.reviewed_at" class="timeline-item">
          <span class="tl-dot" [class.approved]="req.status !== 'rejected'" [class.rejected]="req.status === 'rejected'"></span>
          <span>{{ req.status === 'rejected' ? 'נדחתה' : 'אושרה' }} ע"י {{ req.reviewer_name }} · {{ formatDate(req.reviewed_at) }}</span>
        </div>
        <div *ngIf="req.issued_at" class="timeline-item">
          <span class="tl-dot issued"></span>
          <span>הופקה ע"י {{ req.issuer_name }} · {{ formatDate(req.issued_at) }}</span>
        </div>
      </div>
    </div>
  </div>
</div>

<!-- Pagination -->
<div class="pagination" *ngIf="totalPages() > 1">
  <button class="btn btn-secondary btn-sm" [disabled]="currentPage() === 1" (click)="goPage(currentPage() - 1)">→</button>
  <span>עמוד {{ currentPage() }} מתוך {{ totalPages() }}</span>
  <button class="btn btn-secondary btn-sm" [disabled]="currentPage() === totalPages()" (click)="goPage(currentPage() + 1)">←</button>
</div>

<!-- Review Modal -->
<div *ngIf="reviewModal()" class="modal-backdrop" (click)="closeReview()">
  <div class="modal card" (click)="$event.stopPropagation()">
    <div class="modal-header">
      <h3>{{ reviewDecision() === 'approved' ? '✓ אישור בקשה' : '✗ דחיית בקשה' }}</h3>
    </div>
    <div class="modal-body">
      <p><strong>{{ reviewModal()!.student_name }}</strong> — {{ docTitle(reviewModal()) }}</p>
      <p *ngIf="reviewModal()!.requested_type" class="modal-hint">האישור שהתבקש: {{ reviewModal()!.requested_type }}</p>
      <div class="modal-preview">
        <app-approval-doc-preview [type]="typeFor(reviewModal())" [title]="docTitle(reviewModal())" [bodyHtml]="renderTemplate(reviewModal())"></app-approval-doc-preview>
      </div>
      <button *ngIf="reviewDecision() === 'approved'" type="button" class="btn btn-secondary btn-sm"
        (click)="openEdit(reviewModal()); closeReview()">✏️ לערוך את הנוסח לפני האישור</button>
      <label class="field">
        <span>הערה (אופציונלי)</span>
        <textarea [(ngModel)]="reviewNote" rows="3" placeholder="הוסיפי הערה לבודקת/תלמידה..."></textarea>
      </label>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" (click)="closeReview()">ביטול</button>
      <button class="btn" [class.btn-primary]="reviewDecision() === 'approved'" [class.btn-danger]="reviewDecision() === 'rejected'"
        [disabled]="reviewing()" (click)="submitReview()">
        @if (reviewing()) { מעבד... }
        @else { {{ reviewDecision() === 'approved' ? 'אשר בקשה' : 'דחה בקשה' }} }
      </button>
    </div>
  </div>
</div>

<!-- Edit document modal -->
<div *ngIf="editModal()" class="modal-backdrop" (click)="closeEdit()">
  <div class="modal modal-wide card" (click)="$event.stopPropagation()">
    <div class="modal-header">
      <h3>✏️ עריכת האישור · {{ editModal()!.student_name }}</h3>
    </div>
    <div class="modal-body edit-grid">
      <div class="edit-fields">
        <p class="modal-hint">השינויים נשמרים רק לאישור של התלמידה הזו. סוג האישור עצמו לא משתנה.</p>
        <p *ngIf="editModal()!.requested_type" class="modal-hint">האישור שהתבקש: {{ editModal()!.requested_type }}</p>
        <label class="field">
          <span>כותרת האישור</span>
          <input type="text" [(ngModel)]="editTitle" maxlength="80">
        </label>
        <label class="field">
          <span>נוסח האישור</span>
          <textarea [(ngModel)]="editBody" rows="14" class="edit-body"></textarea>
        </label>
        <button type="button" class="btn btn-secondary btn-sm reset-btn" (click)="resetEditToTemplate()">↺ חזרה לנוסח המקורי של סוג האישור</button>
        <p *ngIf="editError()" class="error-msg">{{ editError() }}</p>
      </div>
      <div class="edit-preview">
        <app-approval-doc-preview [type]="typeFor(editModal())" [title]="editTitle" [bodyHtml]="textToHtml(editBody)"></app-approval-doc-preview>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" (click)="closeEdit()">ביטול</button>
      <button class="btn btn-primary" [disabled]="savingEdit()" (click)="saveEdit()">
        {{ savingEdit() ? 'שומרת...' : 'שמירת האישור' }}
      </button>
    </div>
  </div>
</div>

<!-- New approval type from an "other" request -->
<div *ngIf="newTypeFor()" class="modal-backdrop" (click)="closeNewType()">
  <div class="modal modal-wide card" (click)="$event.stopPropagation()">
    <div class="modal-header">
      <h3>➕ סוג אישור חדש</h3>
    </div>
    <div class="modal-body edit-grid">
      <div class="edit-fields">
        <p class="modal-hint">
          {{ newTypeFor()!.student_name }} ביקשה: <strong>{{ newTypeFor()!.requested_type }}</strong><br>
          הסוג החדש יישמר ברשימת סוגי האישורים ויופיע מעכשיו גם בקיוסק. הבקשה הזו תשויך אליו.
        </p>
        <label class="field">
          <span>שם סוג האישור</span>
          <input type="text" [(ngModel)]="newTypeName" maxlength="80" placeholder="לדוגמה: אישור השתתפות בקורס">
        </label>
        <label class="field">
          <span>נוסח האישור</span>
          <textarea [(ngModel)]="newTypeTemplate" rows="12" class="edit-body"></textarea>
        </label>
        <div class="placeholders">
          <span>אפשר להוסיף לנוסח:</span>
          <button *ngFor="let ph of placeholders" type="button" class="ph-chip" (click)="newTypeTemplate = newTypeTemplate + ph">{{ ph }}</button>
        </div>
        <div class="field" *ngIf="signers().length">
          <span>חתימות על האישור</span>
          <label *ngFor="let sg of signers()" class="signer-option">
            <input type="checkbox" [checked]="newTypeSigners.has(sg.id)" (change)="toggleSigner(sg.id)"> {{ sg.title }}
          </label>
        </div>
        <p *ngIf="newTypeError()" class="error-msg">{{ newTypeError() }}</p>
      </div>
      <div class="edit-preview">
        <app-approval-doc-preview [type]="null" [title]="newTypeName" [bodyHtml]="renderTemplate(newTypeFor(), newTypeTemplate)"></app-approval-doc-preview>
      </div>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" (click)="closeNewType()">ביטול</button>
      <button class="btn btn-primary" [disabled]="savingNewType()" (click)="saveNewType()">
        {{ savingNewType() ? 'שומרת...' : 'יצירת הסוג ושיוך הבקשה' }}
      </button>
    </div>
  </div>
</div>
  `,
  styles: [`
.page-header { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; }
.page-header h1 { font-size: 1.8rem; margin: 0 0 4px; }
.subtitle { color: var(--text-muted); font-size: 0.9rem; margin: 0; }
.header-actions { display: flex; gap: 10px; }

.flow-steps { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-top: 8px; font-size: 0.8rem; color: var(--text-muted); }
.flow-steps span:not(.flow-arrow) { background: var(--surface-2); border: 1px solid var(--border); border-radius: 20px; padding: 2px 10px; }
.flow-arrow { color: var(--primary); font-weight: 700; }
.empty-hint { font-size: 0.85rem; color: var(--text-muted); }
.stats-row { display: flex; gap: 12px; margin-bottom: 20px; flex-wrap: wrap; }
.stat-card {
  flex: 1; min-width: 90px; padding: 14px 10px; border: 1.5px solid var(--border);
  border-radius: 10px; background: var(--surface); cursor: pointer;
  display: flex; flex-direction: column; align-items: center; gap: 4px;
  transition: all 0.15s; font: inherit;
}
.stat-card:hover, .stat-card.active { border-color: var(--primary); background: var(--primary-light); }
.stat-num { font-size: 1.8rem; font-weight: 800; line-height: 1; }
.stat-num.pending { color: #f59e0b; }
.stat-num.approved { color: #10b981; }
.stat-num.rejected { color: #ef4444; }
.stat-num.issued { color: var(--primary); }
.stat-num.all { color: var(--text-muted); }
.stat-label { font-size: 0.75rem; color: var(--text-muted); font-weight: 600; }

.filters { padding: 14px 16px; margin-bottom: 16px; }
.filter-row { display: flex; gap: 16px; flex-wrap: wrap; }
.field { display: grid; gap: 5px; min-width: 160px; flex: 1; }
.field span { font-size: 0.8rem; font-weight: 700; color: var(--text-muted); }
.field input, .field select, .field textarea {
  border: 1.5px solid var(--border); border-radius: 8px; padding: 8px 12px;
  font: inherit; font-size: 0.9rem; background: var(--surface-2);
}

.loading-state { text-align: center; padding: 48px; color: var(--text-muted); }
.empty-state { padding: 48px; text-align: center; }
.empty-icon { font-size: 3rem; margin-bottom: 12px; }
.empty-state p { color: var(--text-muted); margin-bottom: 16px; }

.requests-list { display: flex; flex-direction: column; gap: 12px; }
.request-card { padding: 0; overflow: hidden; }
.request-header {
  display: flex; justify-content: space-between; align-items: flex-start;
  padding: 14px 16px; gap: 12px; flex-wrap: wrap;
}
.request-info { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.student-name { font-size: 1rem; font-weight: 700; }
.student-meta { font-size: 0.8rem; color: var(--text-muted); }
.request-type-badge { display: flex; flex-direction: column; align-items: flex-end; gap: 3px; }
.request-type-badge span { font-size: 0.85rem; }
.request-date { font-size: 0.75rem; color: var(--text-muted); }

.status-badge { padding: 3px 10px; border-radius: 20px; font-size: 0.75rem; font-weight: 700; }
.status-pending { background: #fef3c7; color: #92400e; }
.status-approved { background: #d1fae5; color: #065f46; }
.status-rejected { background: #fee2e2; color: #991b1b; }
.status-issued { background: var(--primary-light); color: var(--primary); }

.request-body, .reviewer-note {
  padding: 8px 16px 0;
  display: flex; gap: 8px; align-items: flex-start; font-size: 0.85rem;
}
.reviewer-note { background: #f0fdf4; padding: 8px 16px; }
.note-label { font-weight: 700; color: var(--text-muted); white-space: nowrap; }
.note-text { color: var(--text); flex: 1; }
.reviewer-name { color: var(--text-muted); font-style: italic; }

.request-actions {
  display: flex; gap: 8px; padding: 10px 16px 14px; flex-wrap: wrap;
}
.btn-sm { padding: 6px 12px; font-size: 0.8rem; }
.btn-danger { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
.btn-danger:hover { background: #fecaca; }

.request-detail { border-top: 1px solid var(--border); padding: 16px; display: grid; grid-template-columns: 1fr auto; gap: 20px; }
.modal-preview { display: flex; justify-content: center; margin: 12px 0; }
.detail-timeline { display: flex; flex-direction: column; gap: 10px; min-width: 220px; }
.timeline-item { display: flex; align-items: center; gap: 10px; font-size: 0.8rem; color: var(--text-muted); }
.tl-dot {
  width: 10px; height: 10px; border-radius: 50%; background: #ccc; flex-shrink: 0;
}
.tl-dot.created { background: var(--text-muted); }
.tl-dot.approved { background: #10b981; }
.tl-dot.rejected { background: #ef4444; }
.tl-dot.issued { background: var(--primary); }

.pagination { display: flex; justify-content: center; align-items: center; gap: 16px; margin-top: 20px; }

.modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000; }
.modal { max-width: 440px; width: 90%; max-height: 92vh; overflow-y: auto; }
.modal-header { padding: 16px 20px; border-bottom: 1px solid var(--border); }
.modal-header h3 { margin: 0; }
.modal-body { padding: 20px; display: grid; gap: 14px; }
.modal-body p { margin: 0; }
.modal-wide { max-width: 860px; width: 94%; }
.edit-grid { grid-template-columns: 1fr 300px; align-items: start; }
@media (max-width: 760px) { .edit-grid { grid-template-columns: 1fr; } }
.edit-fields { display: grid; gap: 12px; }
.edit-body { font-family: inherit; line-height: 1.6; resize: vertical; }
.edit-preview { display: flex; justify-content: center; position: sticky; top: 0; }
.reset-btn { justify-self: start; }
.modal-hint { font-size: 0.82rem; color: var(--text-muted); margin: 0; line-height: 1.5; }
.error-msg { color: #ef4444; font-size: 0.85rem; margin: 0; }
.edited-badge { margin-inline-start: 6px; padding: 1px 8px; border-radius: 10px; font-size: 0.7rem; font-weight: 700; background: #ede9fe; color: #5b21b6; }
.requested-type {
  margin: 0 16px; padding: 10px 12px; border-radius: 8px; background: #fff7ed; border: 1px solid #fed7aa;
  display: flex; gap: 10px; align-items: center; justify-content: space-between; flex-wrap: wrap; font-size: 0.85rem;
}
.requested-type .note-text { font-weight: 600; }
.type-linked { font-size: 0.78rem; color: #065f46; font-weight: 700; }
.placeholders { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 0.78rem; color: var(--text-muted); }
.ph-chip { border: 1px solid var(--border); background: var(--surface-2); border-radius: 12px; padding: 2px 9px; font: inherit; font-size: 0.78rem; cursor: pointer; }
.ph-chip:hover { border-color: var(--primary); }
.signer-option { display: flex; align-items: center; gap: 6px; font-size: 0.85rem; }
.modal-footer { padding: 12px 20px; border-top: 1px solid var(--border); display: flex; gap: 10px; justify-content: flex-end; }
  `]
})
export class ApprovalRequestsComponent implements OnInit, OnDestroy {
  readonly toStudyYear = toStudyYear;

  tab = signal<TabType>('pending');
  loading = signal(false);
  requests = signal<any[]>([]);
  stats = signal<{ pending: number; approved: number; rejected: number; issued: number }>({ pending: 0, approved: 0, rejected: 0, issued: 0 });
  private refreshTimer?: ReturnType<typeof setInterval>;
  approvalTypes = signal<any[]>([]);
  total = signal(0);
  currentPage = signal(1);
  totalPages = computed(() => Math.max(1, Math.ceil(this.total() / 30)));

  expandedId = signal<number | null>(null);
  filterTypeId = '';
  filterStudent = '';
  private searchTimer: any;

  reviewModal = signal<any | null>(null);
  reviewDecision = signal<'approved' | 'rejected'>('approved');
  reviewNote = '';
  reviewing = signal(false);

  editModal = signal<any | null>(null);
  editTitle = '';
  editBody = '';
  editError = signal('');
  savingEdit = signal(false);

  readonly placeholders = ['{{שם}}', '{{תז}}', '{{מסלול}}', '{{שנה}}', '{{תאריך לידה}}', '{{כתובת}}'];
  signers = signal<{ id: number; title: string }[]>([]);
  newTypeFor = signal<any | null>(null);
  newTypeName = '';
  newTypeTemplate = '';
  newTypeSigners = new Set<number>();
  newTypeError = signal('');
  savingNewType = signal(false);

  constructor(private api: ApiService, public auth: AuthService) {}

  ngOnInit() {
    this.loadTypes();
    this.loadStats();
    this.load();
    // בקשות חדשות מופיעות לבד, בלי לרענן את הדף
    this.refreshTimer = setInterval(() => {
      if (this.reviewModal() || this.editModal() || this.newTypeFor()) return;
      this.loadStats(true);
      this.load(true);
    }, 30000);
  }

  ngOnDestroy() {
    clearInterval(this.refreshTimer);
  }

  loadStats(background = false) {
    this.api.getApprovalRequestStats(background).subscribe({ next: s => this.stats.set(s), error: () => {} });
  }

  setTab(t: TabType) {
    this.tab.set(t);
    this.currentPage.set(1);
    this.load();
  }

  load(background = false) {
    if (!background) this.loading.set(true);
    const status = this.tab() === 'all' ? undefined : this.tab();
    this.api.getApprovalRequests({
      status,
      q: this.filterStudent.trim() || undefined,
      type_id: this.filterTypeId ? Number(this.filterTypeId) : undefined,
      page: this.currentPage(),
      per_page: 30
    }, background).subscribe({
      next: data => {
        this.requests.set(data.rows);
        this.total.set(data.total);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  onSearchInput() {
    clearTimeout(this.searchTimer);
    this.currentPage.set(1);
    this.searchTimer = setTimeout(() => this.load(), 400);
  }

  goPage(p: number) {
    this.currentPage.set(p);
    this.load();
  }

  toggleDetail(id: number) {
    this.expandedId.set(this.expandedId() === id ? null : id);
  }

  // הנוסח של האישור: הנוסח שנערך לבקשה הזו, ואם לא נערך — התבנית של סוג האישור
  renderTemplate(req: any, source?: string): string {
    if (!req) return '';
    const text = source ?? req.custom_body ?? req.approval_template ?? '';
    return this.fillTemplate(req, escapeHtml(text), v => `<strong>${escapeHtml(v)}</strong>`, escapeHtml)
      .split('\n')
      .map(l => l.trim() ? `<p>${l}</p>` : '<p class="ap-spacer"></p>')
      .join('');
  }

  private fillTemplate(req: any, text: string, strong: (v: string) => string, plain: (v: string) => string): string {
    const studyYear = toStudyYear(req.student_year);
    const track = `${req.student_track || ''}${studyYear ? ' ' + studyYear : ''}`;
    return text
      .replace(/\{\{שם\}\}/g, strong(String(req.student_name ?? '')))
      .replace(/\{\{תז\}\}/g, strong(String(req.student_id_number ?? '')))
      .replace(/\{\{שנה\}\}/g, plain(String(new Date().getFullYear())))
      .replace(/\{\{מסלול\}\}/g, plain(track))
      .replace(/\{\{תאריך לידה\}\}/g, plain(req.birth_date || '___'))
      .replace(/\{\{כתובת\}\}/g, plain(req.address || '___'));
  }

  docTitle(req: any): string {
    return req?.custom_title || req?.approval_type_name || '';
  }

  textToHtml(text: string): string {
    return this.renderTemplate(this.editModal(), text);
  }

  canEdit(req: any) { return req.status === 'pending' || req.status === 'approved'; }
  canManageTypes() { return ['admin', 'secretary'].includes(this.auth.user()?.role || ''); }

  loadTypes() {
    this.api.getApprovalTypes().subscribe(t => this.approvalTypes.set(t));
  }

  // ── עריכת האישור לפני ההפקה ──
  openEdit(req: any) {
    if (!req) return;
    this.editModal.set(req);
    this.editTitle = this.docTitle(req);
    this.editBody = req.custom_body ?? this.templateAsText(req);
    this.editError.set('');
  }

  private templateAsText(req: any): string {
    const same = (v: string) => v;
    return this.fillTemplate(req, req.approval_template || '', same, same);
  }

  resetEditToTemplate() {
    const req = this.editModal();
    if (!req) return;
    this.editTitle = req.approval_type_name || '';
    this.editBody = this.templateAsText(req);
  }

  closeEdit() { this.editModal.set(null); }

  saveEdit() {
    const req = this.editModal();
    if (!req) return;
    const title = this.editTitle.trim();
    const body = this.editBody.trim();
    if (!body) { this.editError.set('הנוסח לא יכול להיות ריק'); return; }
    // נוסח שלא השתנה מהתבנית לא נשמר כעריכה, כדי ששינוי עתידי בסוג האישור יחול עליו
    const sameTitle = title === (req.approval_type_name || '');
    const sameBody = body === this.templateAsText(req).trim();
    this.savingEdit.set(true);
    this.api.updateApprovalRequestContent(req.id, sameTitle ? '' : title, sameBody ? '' : body).subscribe({
      next: res => {
        this.savingEdit.set(false);
        this.editModal.set(null);
        this.requests.update(list => list.map(r => r.id === req.id ? { ...r, custom_title: res.custom_title, custom_body: res.custom_body } : r));
      },
      error: err => {
        this.savingEdit.set(false);
        this.editError.set(err.error?.error || 'שמירת האישור נכשלה');
      }
    });
  }

  // ── סוג אישור חדש מבקשת "אחר" ──
  openNewType(req: any) {
    this.newTypeFor.set(req);
    this.newTypeName = String(req.requested_type || '').slice(0, 80);
    this.newTypeTemplate = 'לכל המעוניין,\n\nהננו לאשר כי התלמידה {{שם}}, ת.ז. {{תז}},\nלומדת במוסדנו במסלול {{מסלול}} בשנת הלימודים {{שנה}}.\n\n\n\nבברכה,\nההנהלה';
    this.newTypeError.set('');
    this.newTypeSigners = new Set();
    this.api.getApprovalSigners().subscribe({
      next: list => {
        this.signers.set(list);
        if (list.length && !this.newTypeSigners.size) this.newTypeSigners = new Set([list[0].id]);
      },
      error: () => this.signers.set([])
    });
  }

  toggleSigner(id: number) {
    const next = new Set(this.newTypeSigners);
    next.has(id) ? next.delete(id) : next.add(id);
    this.newTypeSigners = next;
  }

  closeNewType() { this.newTypeFor.set(null); }

  saveNewType() {
    const req = this.newTypeFor();
    if (!req) return;
    const name = this.newTypeName.trim();
    const template = this.newTypeTemplate.trim();
    if (!name) { this.newTypeError.set('יש לכתוב שם לסוג האישור'); return; }
    if (!template) { this.newTypeError.set('יש לכתוב נוסח לאישור'); return; }
    this.savingNewType.set(true);
    this.newTypeError.set('');
    this.api.createApprovalType({ name, template, type: 'regular', signer_ids: [...this.newTypeSigners] }).subscribe({
      next: created => {
        this.api.setApprovalRequestType(req.id, created.id).subscribe({
          next: () => {
            this.savingNewType.set(false);
            this.newTypeFor.set(null);
            this.loadTypes();
            this.load(true);
          },
          error: err => {
            this.savingNewType.set(false);
            this.newTypeError.set(err.error?.error || 'הסוג נוצר, אבל שיוך הבקשה אליו נכשל');
          }
        });
      },
      error: err => {
        this.savingNewType.set(false);
        this.newTypeError.set(err.error?.error || 'יצירת סוג האישור נכשלה');
      }
    });
  }

  typeFor(req: any) {
    return this.approvalTypes().find(t => t.id === req.approval_type_id) || null;
  }

  statusLabel(s: string) {
    return ({ pending: 'ממתינה', approved: 'מאושרת', rejected: 'נדחתה', issued: 'הופקה' })[s] ?? s;
  }

  formatDate(d: string) {
    if (!d) return '';
    return new Date(d).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  canReview() { return this.auth.hasPermission('approvals', 'edit'); }
  canSubmit() { return this.auth.hasPermission('approvals', 'create'); }
  isAdmin() { return this.auth.user()?.role === 'admin'; }

  openReview(req: any, decision: 'approved' | 'rejected') {
    this.reviewModal.set(req);
    this.reviewDecision.set(decision);
    this.reviewNote = '';
  }

  closeReview() { this.reviewModal.set(null); }

  submitReview() {
    const req = this.reviewModal();
    if (!req) return;
    this.reviewing.set(true);
    this.api.reviewApprovalRequest(req.id, this.reviewDecision(), this.reviewNote).subscribe({
      next: () => {
        this.reviewing.set(false);
        this.reviewModal.set(null);
        this.loadStats();
        this.load();
      },
      error: err => {
        this.reviewing.set(false);
        alert(err.error?.error || 'שגיאה בביצוע הפעולה');
      }
    });
  }

  printAndIssue(req: any) {
    this.printRequest(req);
    this.api.issueApprovalRequest(req.id).subscribe({
      next: () => { this.loadStats(); this.load(); },
      error: err => alert(err.error?.error || 'שגיאה בסימון כהופק')
    });
  }

  private printRequest(req: any) {
    const today = new Date();
    const dateHe = today.toLocaleDateString('he-IL');
    const hebrewDate = formatHebrewDate(today);
    const assetUrl = (p: string) => new URL(p, window.location.origin).href;
    // החתימות והרקע נלקחים מההגדרה העדכנית של סוג האישור
    const type = this.typeFor(req);
    const bodyHtml = this.renderTemplate(req);

    const win = window.open('', '_blank', 'width=800,height=900');
    if (!win) { alert('חלון ההדפסה נחסם. אפשרי חלונות קופצים לאתר ונסי שוב.'); return; }

    win.document.write(`<!DOCTYPE html><html dir="rtl"><head><meta charset="utf-8">
<title>${escapeHtml(this.docTitle(req))} - ${escapeHtml(req.student_name || '')}</title>
<style>
@import url('https://fonts.googleapis.com/css2?family=Heebo:wght@400;700;900&display=swap');
*{box-sizing:border-box;margin:0;padding:0}body{font-family:'Heebo',Arial,sans-serif;background:white;direction:rtl}
html,body{width:148mm;height:210mm;margin:0}
.ap{width:148mm;height:210mm;padding:10mm 12mm;display:flex;flex-direction:column;position:relative;overflow:hidden;isolation:isolate}
.ap-bg{position:absolute;inset:0;z-index:0;width:100%;height:100%;object-fit:fill}
.ap-c{position:relative;z-index:1;display:flex;flex-direction:column;flex:1;min-height:0}
.ap-top{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8mm}
.ap-tl{display:flex;flex-direction:column;gap:3px;text-align:right}
.ap-bsd{font-size:.8rem;color:#333;font-weight:700}
.ap-date{font-size:.78rem;color:#444}
.ap-date-he{direction:rtl;font-size:.75rem;color:#555}
.ap-title{font-size:1.45rem;font-weight:900;text-align:center;margin-bottom:5mm;color:#1a1a1a}
.ap-body{font-size:.95rem;line-height:1.7;text-align:right;color:#1a1a1a;padding-right:3mm}
.ap-body p{margin:0 0 2.5mm}.ap-body p.ap-spacer{height:2mm;font-size:0;line-height:0;margin:0}
${SIGNATURES_PRINT_CSS}
@media print{@page{size:A5 portrait;margin:0}html,body,ap{width:148mm;height:210mm;margin:0}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<div class="ap">
<img src="${assetUrl(approvalBackgroundUrl(type))}" class="ap-bg" alt="">
<div class="ap-c">
<div class="ap-top">
<div class="ap-tl">
<div class="ap-bsd">בס"ד</div>
<div class="ap-date">${dateHe}</div>
<div class="ap-date-he">${hebrewDate}</div>
</div>
</div>
<div class="ap-title">${escapeHtml(this.docTitle(req))}</div>
<div class="ap-body">${bodyHtml}</div>
<div class="ap-footer">${signaturesHtml(type, assetUrl)}</div>
</div>
</div>
</body></html>`);
    win.document.close();
    printApprovalDocument(win);
  }

  deleteRequest(id: number) {
    if (!confirm('למחוק בקשה זו?')) return;
    this.api.deleteApprovalRequest(id).subscribe({
      next: () => { this.loadStats(); this.load(); },
      error: err => alert(err.error?.error || 'שגיאה במחיקה')
    });
  }
}
