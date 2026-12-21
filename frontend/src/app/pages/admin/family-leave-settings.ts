import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

type FamilyLeaveEvent = 'wedding' | 'engagement';
interface FamilyLeaveRule {
enabled: boolean;
days_before: number;
days_after: number;
until_wedding: boolean;
max_days: number | null;
}
interface CustomFamilyLeaveRule extends FamilyLeaveRule {
id: string;
label: string;
}
type FamilyLeaveSettings = Record<FamilyLeaveEvent, FamilyLeaveRule> & { custom: CustomFamilyLeaveRule[] };

/** הגדרות חופשה לחתונה, לאירוסין ולסוגי חופשה נוספים (מסך ניהול > תלמידות). */
@Component({
  selector: 'app-family-leave-settings',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="card leave-card">
  <div class="section-title">💍 חופשה לחתונה ולאירוסין</div>
  <p class="import-hint">
    היעדרות של תלמידה בתקופה שמוגדרת כאן תיחשב מאושרת ולא תיספר באחוזי ההיעדרות.
    הימים נספרים בימים קלנדריים ביחס לתאריך החתונה או האירוסין שבכרטיס התלמידה.
    במגבלת ימים נספרים ימי היעדרות שונים לפי סדר הופעתם; שדה ריק — כל ימי התקופה מאושרים.
  </p>
  <div class="leave-rules">
    <div *ngFor="let ev of familyLeaveEvents" class="leave-rule" [class.on]="familyLeave[ev.key].enabled">
      <div class="leave-rule-head">
        <label class="leave-toggle">
          <input type="checkbox" [(ngModel)]="familyLeave[ev.key].enabled">
          <span>{{ ev.label }}</span>
        </label>
        <span class="leave-state">{{ familyLeave[ev.key].enabled ? 'פעיל' : 'כבוי' }}</span>
      </div>
      <ng-container *ngIf="familyLeave[ev.key].enabled">
        <div class="leave-fields">
          <label class="field-label">ימים לפני
            <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="familyLeave[ev.key].days_before">
          </label>
          <label class="field-label" *ngIf="!familyLeave[ev.key].until_wedding">ימים אחרי
            <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="familyLeave[ev.key].days_after">
          </label>
          <label class="field-label">מקסימום ימים מאושרים
            <input type="number" min="1" max="120" class="admin-input" placeholder="ללא הגבלה" [(ngModel)]="familyLeave[ev.key].max_days">
          </label>
          <label class="leave-check" *ngIf="ev.key === 'engagement'">
            <input type="checkbox" [(ngModel)]="familyLeave.engagement.until_wedding"> עד החתונה
          </label>
        </div>
        <p class="leave-summary">{{ familyLeaveSummary(ev.key) }}</p>
      </ng-container>
    </div>

    <div *ngFor="let rule of familyLeave.custom; let i = index" class="leave-rule" [class.on]="rule.enabled">
      <div class="leave-rule-head">
        <label class="leave-toggle">
          <input type="checkbox" [(ngModel)]="rule.enabled">
          <span>חופשה ל{{ rule.label }}</span>
        </label>
        <button type="button" class="leave-remove" (click)="removeCustomFamilyEvent(i)" [attr.aria-label]="'הסרת ' + rule.label">הסרה</button>
      </div>
      <ng-container *ngIf="rule.enabled">
        <div class="leave-fields">
          <label class="field-label">ימים לפני
            <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="rule.days_before">
          </label>
          <label class="field-label" *ngIf="!rule.until_wedding">ימים אחרי
            <input type="number" min="0" max="120" class="admin-input" [(ngModel)]="rule.days_after">
          </label>
          <label class="field-label">מקסימום ימים מאושרים
            <input type="number" min="1" max="120" class="admin-input" placeholder="ללא הגבלה" [(ngModel)]="rule.max_days">
          </label>
          <label class="leave-check">
            <input type="checkbox" [(ngModel)]="rule.until_wedding"> עד החתונה
          </label>
        </div>
        <p class="leave-summary">{{ customFamilyLeaveSummary(rule) }}</p>
        <p class="leave-summary muted-note">את תאריך ה{{ rule.label }} מזינים בכרטיס התלמידה, תחת "אירועים משפחתיים".</p>
      </ng-container>
    </div>
  </div>

  <div class="leave-add">
    <label class="field-label">סוג חופשה נוסף
      <input type="text" maxlength="40" class="admin-input" placeholder="למשל: לידה, שבע ברכות" [(ngModel)]="newFamilyEventLabel"
        (keydown.enter)="addCustomFamilyEvent()">
    </label>
    <button type="button" class="btn btn-secondary" [disabled]="savingFamilyLeave()" (click)="addCustomFamilyEvent()">+ הוספת סוג חופשה</button>
  </div>

  <button class="btn btn-primary" type="button" [disabled]="savingFamilyLeave()" (click)="saveFamilyLeave()">
    <span *ngIf="savingFamilyLeave()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    <ng-container *ngIf="!savingFamilyLeave()">שמירת הגדרות</ng-container>
  </button>
  <div *ngIf="familyLeaveMessage()" class="import-status success" role="status">{{ familyLeaveMessage() }}</div>
  <div *ngIf="familyLeaveError()" class="import-status error" role="alert">{{ familyLeaveError() }}</div>
</div>
`,
  styles: [`
.leave-card { max-width: 760px; margin-top: 20px; }
.import-hint { font-size: .85rem; color: var(--text-muted); line-height: 1.7; margin: 8px 0 0; }
.field-label { font-size: 0.82rem; font-weight: 700; color: var(--text-muted); display: grid; gap: 5px; }
.admin-input { border: 1.5px solid var(--border); border-radius: 8px; padding: 9px 12px; font: inherit; background: var(--surface, #fff);
  color: var(--text); box-sizing: border-box; }
.admin-input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); }
.import-status { margin-top: 12px; padding: 10px 14px; border-radius: 10px; font-size: .9rem; }
.import-status.success { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
.import-status.error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
.btn:disabled { opacity: .55; cursor: not-allowed; }
.leave-rules { display: flex; flex-direction: column; gap: 10px; margin: 14px 0 18px; }
.leave-rule { border: 1.5px solid var(--border); border-radius: 12px; padding: 12px 16px; background: var(--surface, #fff); }
.leave-rule.on { border-color: var(--primary); background: var(--primary-light); }
.leave-rule-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.leave-toggle { display: flex; align-items: center; gap: 10px; font-weight: 700; cursor: pointer; }
.leave-toggle input { width: 18px; height: 18px; accent-color: var(--primary); }
.leave-state { font-size: .78rem; color: var(--text-muted); }
.leave-remove { border: 0; background: none; color: #b91c1c; font: inherit; font-size: .85rem; cursor: pointer; text-decoration: underline; }
.leave-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; margin-top: 12px; align-items: end; }
.leave-fields .admin-input { width: 100%; }
.leave-check { display: flex; align-items: center; gap: 8px; font-size: .88rem; font-weight: 600; padding-bottom: 10px; }
.leave-summary { margin: 10px 0 0; font-size: .85rem; color: var(--text-muted); }
.muted-note { margin-top: 4px; }
.leave-add { display: grid; grid-template-columns: 1fr auto; gap: 10px; align-items: end; padding: 14px 0 16px; border-top: 1px dashed var(--border); margin-bottom: 6px; }
.leave-add .admin-input { width: 100%; }
`],
})
export class FamilyLeaveSettingsComponent implements OnInit {
private readonly http = inject(HttpClient);

familyLeaveEvents: { key: FamilyLeaveEvent; label: string }[] = [
  { key: 'wedding', label: 'חופשה לחתונה' },
  { key: 'engagement', label: 'חופשה לאירוסין' },
];
// ההגדרות שמורות ב־signal: בלי zone.js, השמה לשדה רגיל לא מרעננת את המסך,
// ולכן ההגדרות שנטענו מהשרת לא הופיעו (נראה כאילו השמירה לא עבדה).
private readonly settings = signal<FamilyLeaveSettings>({
  wedding: { enabled: false, days_before: 7, days_after: 7, until_wedding: false, max_days: null },
  engagement: { enabled: false, days_before: 0, days_after: 6, until_wedding: false, max_days: 2 },
  custom: [],
});
get familyLeave(): FamilyLeaveSettings { return this.settings(); }
set familyLeave(value: FamilyLeaveSettings) { this.settings.set(value); }
newFamilyEventLabel = '';
savingFamilyLeave = signal(false);
familyLeaveMessage = signal('');
familyLeaveError = signal('');

ngOnInit() { this.loadFamilyLeave(); }

loadFamilyLeave() {
  this.http.get<FamilyLeaveSettings>('/api/attendance/family-leave-settings').subscribe({
    next: settings => this.familyLeave = settings,
    error: () => this.familyLeaveError.set('טעינת הגדרות החופשה נכשלה')
  });
}

familyLeaveSummary(key: FamilyLeaveEvent): string {
  const rule = this.familyLeave[key];
  const event = key === 'wedding' ? 'החתונה' : 'האירוסין';
  const before = Number(rule.days_before) || 0;
  const start = before ? `${before} ימים לפני ${event}` : `יום ${event}`;
  const end = rule.until_wedding ? 'יום החתונה' : `${Number(rule.days_after) || 0} ימים אחרי ${event}`;
  const limit = rule.max_days ? `עד ${rule.max_days} ימי היעדרות מאושרים` : 'כל ימי ההיעדרות מאושרים';
  return `${before ? 'מ־' : 'מ'}${start} ועד ${end} — ${limit}.`;
}

addCustomFamilyEvent() {
  const label = this.newFamilyEventLabel.trim();
  this.familyLeaveMessage.set('');
  this.familyLeaveError.set('');
  if (!label) {
    this.familyLeaveError.set('יש לכתוב שם לסוג החופשה, למשל "לידה"');
    return;
  }
  if (this.familyLeave.custom.some(rule => rule.label === label)) {
    this.familyLeaveError.set(`סוג החופשה "${label}" כבר קיים`);
    return;
  }
  this.familyLeave = { ...this.familyLeave, custom: [...this.familyLeave.custom, {
    id: 'custom_' + Date.now().toString(36),
    label,
    enabled: true,
    days_before: 0,
    days_after: 0,
    until_wedding: false,
    max_days: null,
  }] };
  this.newFamilyEventLabel = '';
  this.saveFamilyLeave(`סוג החופשה "${label}" נוסף ונשמר. אפשר לקבוע לו ימים ולשמור.`);
}

removeCustomFamilyEvent(index: number) {
  const rule = this.familyLeave.custom[index];
  if (!rule || !confirm(`להסיר את סוג החופשה "${rule.label}"?`)) return;
  this.familyLeave = { ...this.familyLeave, custom: this.familyLeave.custom.filter((_, i) => i !== index) };
  this.saveFamilyLeave(`סוג החופשה "${rule.label}" הוסר`);
}

customFamilyLeaveSummary(rule: CustomFamilyLeaveRule): string {
  const before = Number(rule.days_before) || 0;
  const start = before ? `${before} ימים לפני ${rule.label}` : `יום ${rule.label}`;
  const end = rule.until_wedding ? 'יום החתונה' : `${Number(rule.days_after) || 0} ימים אחרי ${rule.label}`;
  const limit = rule.max_days ? `עד ${rule.max_days} ימי היעדרות מאושרים` : 'כל ימי ההיעדרות מאושרים';
  return `מ־${start} ועד ${end} — ${limit}.`;
}

saveFamilyLeave(successMessage = 'ההגדרות נשמרו') {
  if (this.savingFamilyLeave()) return;
  this.savingFamilyLeave.set(true);
  this.familyLeaveMessage.set('');
  this.familyLeaveError.set('');
  this.http.put<FamilyLeaveSettings>('/api/attendance/family-leave-settings', this.familyLeave).subscribe({
    next: settings => {
      this.familyLeave = settings;
      this.savingFamilyLeave.set(false);
      this.familyLeaveMessage.set(successMessage);
    },
    error: error => {
      this.savingFamilyLeave.set(false);
      this.familyLeaveError.set(error.error?.error || 'שמירת ההגדרות נכשלה');
    }
  });
}

}
