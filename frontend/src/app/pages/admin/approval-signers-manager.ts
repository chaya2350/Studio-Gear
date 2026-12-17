import { Component, EventEmitter, Input, Output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, ApprovalSigner } from '../../services/api.service';

// ניהול החתימות לאישורים: מנהלת, מזכירה, מורה או כל חותמת אחרת
@Component({
selector: 'app-approval-signers-manager',
imports: [CommonModule, FormsModule],
template: `
<div class="section-title"> חתימות לאישורים</div>
<p class="signers-hint">מעלים כאן חתימה של המנהלת, המזכירה, מורה או כל חותמת אחרת. בכל סוג אישור בוחרים אילו חתימות יופיעו בתחתיתו. עדיף תמונת PNG עם רקע שקוף.</p>
<div class="signer-list">
<div *ngFor="let signer of signers" class="signer-row">
<div class="signer-thumb">
<img *ngIf="signer.image_url" [src]="signer.image_url" alt="">
<span *ngIf="!signer.image_url">אין תמונה</span>
</div>
<strong>{{ signer.title }}</strong>
<div class="signer-actions">
<button class="btn btn-secondary" style="font-size:0.78rem; padding:5px 12px;" (click)="editSigner(signer)"> עריכה</button>
<button class="btn btn-danger" style="font-size:0.78rem; padding:5px 12px;" [attr.aria-label]="'מחיקת החתימה ' + signer.title" (click)="deleteSigner(signer)"></button>
</div>
</div>
<p *ngIf="!signers.length" class="signers-hint">עדיין לא הועלו חתימות.</p>
</div>

<div class="signer-form" *ngIf="editingSigner() as signer">
<div class="form-group"><label>שם החותמת / תפקיד (יופיע מתחת לחתימה)</label>
<input [(ngModel)]="signer.title" placeholder="למשל: המנהלת, המזכירות, מחנכת הכיתה" maxlength="60"></div>
<div class="form-group">
<label>{{ signer.id ? 'החלפת תמונת החתימה (לא חובה)' : 'תמונת החתימה' }}</label>
<input type="file" accept="image/png,image/jpeg,image/webp" (change)="onSignerFile($event)">
</div>
<p *ngIf="signerError()" class="signer-error">{{ signerError() }}</p>
<div style="display:flex; gap:10px;">
<button class="btn btn-primary" [disabled]="savingSigner()" (click)="saveSigner()">
<span *ngIf="savingSigner()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
<ng-container *ngIf="!savingSigner()">שמירת החתימה</ng-container>
</button>
<button class="btn btn-secondary" [disabled]="savingSigner()" (click)="editingSigner.set(null)">ביטול</button>
</div>
</div>
<button *ngIf="!editingSigner()" class="btn btn-secondary" style="margin-top:12px;" (click)="newSigner()"> הוספת חתימה</button>
`,
styles: [`
.signers-hint { font-size: 0.78rem; color: var(--text-muted); margin: 0 0 10px; line-height: 1.5; }
.signer-actions { display: flex; gap: 6px; }
.signer-error { color: #991b1b; margin-bottom: 10px; }
.signer-list { display: flex; flex-direction: column; gap: 8px; }
.signer-row {
display: flex; align-items: center; gap: 12px;
padding: 8px 14px; border: 1.5px solid var(--border); border-radius: var(--radius-sm);
strong { flex: 1; font-size: 0.9rem; }
}
.signer-thumb {
width: 96px; height: 44px; display: flex; align-items: center; justify-content: center;
background: white; border: 1px dashed var(--border); border-radius: var(--radius-sm);
img { max-width: 100%; max-height: 100%; object-fit: contain; }
span { font-size: 0.7rem; color: var(--text-muted); }
}
.signer-form { margin-top: 12px; padding: 14px; border: 1.5px solid var(--border); border-radius: var(--radius-sm); background: var(--surface-2); }
`]
})
export class ApprovalSignersManagerComponent {
  @Input() signers: ApprovalSigner[] = [];
  @Input() approvalTypes: any[] = [];
  @Output() changed = new EventEmitter<void>();

  editingSigner = signal<{ id: number | null; title: string } | null>(null);
  signerFile: File | null = null;
  signerError = signal('');
  savingSigner = signal(false);

  constructor(private api: ApiService) {}

  newSigner() {
  this.signerError.set('');
  this.signerFile = null;
  this.editingSigner.set({ id: null, title: '' });
  }

  editSigner(signer: ApprovalSigner) {
  this.signerError.set('');
  this.signerFile = null;
  this.editingSigner.set({ id: signer.id, title: signer.title });
  }

  onSignerFile(event: Event) {
  this.signerFile = (event.target as HTMLInputElement).files?.[0] || null;
  this.signerError.set(this.signerFile && this.signerFile.size > 5 * 1024 * 1024 ? 'קובץ החתימה גדול מדי (עד 5MB).' : '');
  }

  saveSigner() {
  const signer = this.editingSigner();
  if (!signer) return;
  if (!signer.title.trim()) { this.signerError.set('יש לכתוב שם או תפקיד לחתימה.'); return; }
  if (!signer.id && !this.signerFile) { this.signerError.set('יש לבחור תמונה של החתימה.'); return; }
  this.signerError.set('');
  this.savingSigner.set(true);
  this.api.saveApprovalSigner(signer.id, signer.title.trim(), this.signerFile).subscribe({
  next: () => {
  this.savingSigner.set(false);
  this.editingSigner.set(null);
  this.signerFile = null;
  this.changed.emit();
  },
  error: error => {
  this.savingSigner.set(false);
  this.signerError.set(error.error?.error || 'שמירת החתימה נכשלה. נסי שוב.');
  }
  });
  }

  deleteSigner(signer: ApprovalSigner) {
  const usedIn = this.approvalTypes.filter(t => (t.signer_ids || []).includes(signer.id)).map(t => t.name);
  const warning = usedIn.length ? `\nהחתימה תוסר גם מ: ${usedIn.join(', ')}` : '';
  if (!confirm(`למחוק את החתימה "${signer.title}"?${warning}`)) return;
  this.api.deleteApprovalSigner(signer.id).subscribe({
  next: () => this.changed.emit(),
  error: error => alert(error.error?.error || 'מחיקת החתימה נכשלה')
  });
  }
}
