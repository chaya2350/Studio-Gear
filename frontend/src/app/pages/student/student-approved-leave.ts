import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, ApprovedLeave } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';

/** בכרטיס התלמידה: ימי חופשה מאושרים שהיעדרות בהם אינה נספרת באחוזי הנוכחות. */
@Component({
  selector: 'app-student-approved-leave',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="leave">
  <strong>ימי חופשה מאושרים</strong>
  <p class="req-note">היעדרות בימים אלה לא נספרת באחוזי הנוכחות. ימי חתונה, אירוסין ואירועים משפחתיים נספרים אוטומטית לפי ההגדרות.</p>
  <div *ngFor="let leave of leaves" class="leave-row">
    <span><strong>{{ leave.reason }}</strong> · {{ formatDate(leave.from_date) }}<ng-container *ngIf="leave.to_date !== leave.from_date"> – {{ formatDate(leave.to_date) }}</ng-container></span>
    <button *ngIf="canEdit()" type="button" class="btn btn-ghost btn-sm" (click)="remove(leave)">הסרה</button>
  </div>
  <div *ngIf="canEdit()" class="leave-form">
    <label>מתאריך <input type="date" [(ngModel)]="from"></label>
    <label>עד תאריך <input type="date" [(ngModel)]="to" [min]="from"></label>
    <label class="grow">סיבה <input [(ngModel)]="reason" maxlength="200" placeholder="לדוגמה: שבע ברכות של אחות, מחלה עם אישור"></label>
    <button type="button" class="btn btn-secondary btn-sm" [disabled]="saving()" (click)="add()">+ הוספת חופשה מאושרת</button>
  </div>
  <p *ngIf="error()" class="error" role="alert">{{ error() }}</p>
</div>
`,
  styles: [`
.leave { margin-top: 16px; }
.req-note { color: var(--text-muted, #6b7280); font-size: .88rem; margin: 4px 0 8px; }
.leave-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid #f1f1f1; }
.leave-form { display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-end; margin-top: 10px; }
.leave-form label { display: flex; flex-direction: column; gap: 4px; font-size: .85rem; }
.leave-form .grow { flex: 1; min-width: 200px; }
.leave-form input { padding: 6px 8px; border: 1px solid #e5e7eb; border-radius: 8px; font: inherit; }
.btn-sm { padding: 4px 10px; font-size: .82rem; }
.error { color: #b91c1c; }
`],
})
export class StudentApprovedLeaveComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);

  @Input({ required: true }) idNumber!: string;
  @Input() leaves: ApprovedLeave[] = [];
  @Output() changed = new EventEmitter<void>();

  from = '';
  to = '';
  reason = '';
  readonly saving = signal(false);
  readonly error = signal('');

  canEdit() { return this.auth.hasPermission('attendance', 'edit'); }

  formatDate(date: string) { return date ? date.split('-').reverse().join('/') : ''; }

  add() {
    this.error.set('');
    this.saving.set(true);
    this.api.addApprovedLeave(this.idNumber, { from_date: this.from, to_date: this.to || this.from, reason: this.reason }).subscribe({
      next: () => {
        this.saving.set(false);
        this.from = this.to = this.reason = '';
        this.changed.emit();
      },
      error: err => {
        this.saving.set(false);
        this.error.set(err?.error?.error || 'שמירת החופשה נכשלה');
      },
    });
  }

  remove(leave: ApprovedLeave) {
    if (!confirm(`להסיר את החופשה "${leave.reason}"? ההיעדרויות בימים אלה ייספרו שוב.`)) return;
    this.api.deleteApprovedLeave(this.idNumber, leave.id).subscribe({
      next: () => this.changed.emit(),
      error: err => this.error.set(err?.error?.error || 'ההסרה נכשלה'),
    });
  }
}
