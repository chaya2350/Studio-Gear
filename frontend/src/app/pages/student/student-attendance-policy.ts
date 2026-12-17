import { Component, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HDate } from '@hebcal/core';
import { ApiService, ApprovedLeave, AttendanceLetter } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { BrandingService } from '../../services/branding.service';
import { printAttendanceLetter } from '../../utils/attendance-letter';

/** בכרטיס התלמידה: מכתבי נוכחות שנשלחו וימי חופשה מאושרים. */
@Component({
  selector: 'app-student-attendance-policy',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="att-letters" *ngIf="attendance.letters?.length">
  <div class="sub-section-title">מכתבים שנשלחו</div>
  <div *ngFor="let l of attendance.letters" class="att-letter-row">
    <span><strong>{{ l.label }}</strong><ng-container *ngIf="l.subject"> (שיעור {{ l.subject }})</ng-container> · {{ formatIsoDate(l.issued_date) }}
      <span class="req-note" *ngIf="l.attendance_pct !== null"> — נוכחות {{ l.attendance_pct }}%<ng-container *ngIf="l.required_pct !== null"> (נדרש {{ l.required_pct }}%)</ng-container></span>
    </span>
    <button type="button" class="btn btn-ghost btn-sm" (click)="reprintLetter(l)">הדפסה</button>
  </div>
</div>

<div class="att-leave">
  <div class="sub-section-title">ימי חופשה מאושרים</div>
  <p class="req-note">היעדרות בימים אלה לא תיספר באחוזי הנוכחות. ימי חתונה ואירוסין מחושבים אוטומטית לפי לוח השנה וההגדרות.</p>
  <div *ngFor="let leave of attendance.approved_leave" class="att-letter-row">
    <span><strong>{{ leave.reason }}</strong> · {{ formatIsoDate(leave.from_date) }}<ng-container *ngIf="leave.to_date !== leave.from_date"> – {{ formatIsoDate(leave.to_date) }}</ng-container></span>
    <button *ngIf="canEditAttendance()" type="button" class="btn btn-ghost btn-sm" (click)="deleteLeave(leave)">הסרה</button>
  </div>
  <div *ngIf="canEditAttendance()" class="att-leave-form">
    <label>מתאריך <input type="date" [(ngModel)]="leaveFrom"></label>
    <label>עד תאריך <input type="date" [(ngModel)]="leaveTo" [min]="leaveFrom"></label>
    <label class="grow">סיבה <input [(ngModel)]="leaveReason" maxlength="200" placeholder="לדוגמה: שבע ברכות של אחות, אבל, מחלה עם אישור"></label>
    <button type="button" class="btn btn-secondary btn-sm" [disabled]="savingLeave()" (click)="addLeave()">+ הוספת חופשה מאושרת</button>
  </div>
  <div *ngIf="leaveError()" class="alert alert-error" role="alert">{{ leaveError() }}</div>
</div>
`,
  styles: [`
.sub-section-title{font-weight:700;margin:18px 0 6px}
.att-letter-row{display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #f1f1f1}
.att-leave-form{display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;margin-top:10px}
.att-leave-form label{display:flex;flex-direction:column;gap:4px;font-size:.85rem}.att-leave-form .grow{flex:1;min-width:200px}
.req-note{color:var(--text-muted,#6b7280);font-size:.88rem}
.att-leave-form input{padding:6px 8px;border:1px solid #e5e7eb;border-radius:8px;font:inherit}
.btn-sm{padding:4px 10px;font-size:.82rem}
`],
})
export class StudentAttendancePolicyComponent {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly brand = inject(BrandingService);

  @Input({ required: true }) attendance: any;
  @Input({ required: true }) student!: { id_number: string; name: string };
  @Input() className = '';
  @Output() changed = new EventEmitter<void>();

  leaveFrom = '';
  leaveTo = '';
  leaveReason = '';
  readonly savingLeave = signal(false);
  readonly leaveError = signal('');

  canEditAttendance() { return this.auth.hasPermission('attendance', 'edit'); }

  formatIsoDate(date: string) { return date ? date.split('-').reverse().join('/') : ''; }

  addLeave() {
    this.leaveError.set('');
    this.savingLeave.set(true);
    this.api.addApprovedLeave(this.student.id_number, {
      from_date: this.leaveFrom, to_date: this.leaveTo || this.leaveFrom, reason: this.leaveReason,
    }).subscribe({
      next: () => {
        this.savingLeave.set(false);
        this.leaveFrom = this.leaveTo = this.leaveReason = '';
        this.changed.emit();
      },
      error: err => {
        this.savingLeave.set(false);
        this.leaveError.set(err?.error?.error || 'שמירת החופשה נכשלה');
      },
    });
  }

  deleteLeave(leave: ApprovedLeave) {
    if (!confirm(`להסיר את החופשה "${leave.reason}"? ההיעדרויות בימים אלה ייספרו שוב.`)) return;
    this.api.deleteApprovedLeave(this.student.id_number, leave.id).subscribe({
      next: () => this.changed.emit(),
      error: err => this.leaveError.set(err?.error?.error || 'ההסרה נכשלה'),
    });
  }

  reprintLetter(letter: AttendanceLetter) {
    const opened = printAttendanceLetter({
      letterType: letter.letter_type,
      category: letter.category,
      subject: letter.subject,
      studentName: this.student.name,
      className: this.className,
      attendancePct: letter.attendance_pct,
      requiredPct: letter.required_pct,
      note: letter.note,
      issuedDate: letter.issued_date,
      hebrewDate: new HDate(new Date(`${letter.issued_date}T12:00:00`)).renderGematriya(true),
      seminaryName: this.brand.fullName(),
    });
    if (!opened) this.leaveError.set('הדפדפן חסם את חלון ההדפסה. יש לאפשר חלונות קופצים ולנסות שוב.');
  }
}
