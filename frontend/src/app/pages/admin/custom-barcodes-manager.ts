import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService, CustomBarcode, CustomBarcodeScans } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { printA4LabelSheet } from '../../utils/label-print';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}

/**
 * ברקודים מותאמים (מסך ניהול > ברקודים): מטרות נוספות שהסמינר מגדיר — כנס, חלוקת ספרים וכו'.
 * מגדירים שם, מדפיסים, וסורקים במסך "רישום נוכחות": קודם את הברקוד הזה ואחריו ברקודי תלמידות.
 */
@Component({
  selector: 'app-custom-barcodes-manager',
  standalone: true,
  imports: [CommonModule, FormsModule],
  template: `
<div class="card admin-card">
  <div class="section-title">ברקודים למטרות נוספות</div>
  <p class="import-hint">
    כאן מגדירים ברקוד לכל דבר שהסמינר רוצה לרשום בסריקה — למשל השתתפות בכנס, קבלת ספר או יציאה מוקדמת.
    מדפיסים את הברקוד, ובמסך <strong>רישום נוכחות</strong> סורקים אותו ואחריו את ברקודי התלמידות.
    כל תלמידה נרשמת פעם אחת ביום לכל ברקוד, ואת הרשימה רואים כאן.
  </p>

  <div class="add-row" *ngIf="canCreate()">
    <label class="field-label">שם הברקוד
      <input type="text" maxlength="60" class="admin-input" placeholder="למשל: כנס חנוכה" [(ngModel)]="newName" (keydown.enter)="create()">
    </label>
    <label class="field-label grow">תיאור (לא חובה)
      <input type="text" maxlength="300" class="admin-input" placeholder="מה רושמים בסריקה" [(ngModel)]="newDescription" (keydown.enter)="create()">
    </label>
    <button type="button" class="btn btn-primary" [disabled]="saving() || !newName.trim()" (click)="create()">+ הוספת ברקוד</button>
  </div>
  <div *ngIf="message()" class="import-status success" role="status">{{ message() }}</div>
  <div *ngIf="error()" class="import-status error" role="alert">{{ error() }}</div>

  <p *ngIf="!loading() && !barcodes().length" class="empty">עדיין לא הוגדרו ברקודים.</p>

  <div class="barcode-list">
    <div *ngFor="let b of barcodes()" class="barcode-item" [class.inactive]="!b.active">
      <img class="barcode-img" [src]="barcodeUrl(b.code)" [alt]="'ברקוד ' + b.name">
      <div class="barcode-body">
        <ng-container *ngIf="editingId() !== b.id; else editForm">
          <div class="barcode-name">{{ b.name }} <span *ngIf="!b.active" class="badge">מושבת</span></div>
          <div class="barcode-desc" *ngIf="b.description">{{ b.description }}</div>
          <div class="barcode-meta"><span class="code">{{ b.code }}</span> · {{ b.scan_count }} סריקות</div>
        </ng-container>
        <ng-template #editForm>
          <div class="edit-fields">
            <input type="text" maxlength="60" class="admin-input" [(ngModel)]="editName" aria-label="שם הברקוד">
            <input type="text" maxlength="300" class="admin-input" [(ngModel)]="editDescription" placeholder="תיאור" aria-label="תיאור">
          </div>
        </ng-template>
        <div class="actions">
          <ng-container *ngIf="editingId() !== b.id">
            <button type="button" class="btn btn-secondary btn-sm" (click)="printPage(b)">הדפסה</button>
            <button type="button" class="btn btn-secondary btn-sm" (click)="printLabels(b)">דף מדבקות</button>
            <button type="button" class="btn btn-secondary btn-sm" (click)="toggleScans(b)">{{ scansFor()?.barcode?.id === b.id ? 'הסתרת סריקות' : 'סריקות' }}</button>
            <button *ngIf="canEdit()" type="button" class="btn btn-secondary btn-sm" (click)="startEdit(b)">עריכה</button>
            <button *ngIf="canEdit()" type="button" class="btn btn-secondary btn-sm" (click)="toggleActive(b)">{{ b.active ? 'השבתה' : 'הפעלה' }}</button>
            <button *ngIf="canDelete()" type="button" class="btn btn-danger-soft btn-sm" (click)="remove(b)">מחיקה</button>
          </ng-container>
          <ng-container *ngIf="editingId() === b.id">
            <button type="button" class="btn btn-primary btn-sm" [disabled]="saving() || !editName.trim()" (click)="saveEdit(b)">שמירה</button>
            <button type="button" class="btn btn-secondary btn-sm" (click)="editingId.set(null)">ביטול</button>
          </ng-container>
        </div>

        <div *ngIf="scansFor() as s" class="scans">
          <ng-container *ngIf="s.barcode.id === b.id">
            <div class="scans-head">
              <label class="field-label">תאריך
                <select class="admin-input" [ngModel]="s.date || ''" (ngModelChange)="loadScans(b.id, $event)">
                  <option value="">כל התאריכים</option>
                  <option *ngFor="let d of s.days" [value]="d.date">{{ d.date }} ({{ d.count }})</option>
                </select>
              </label>
              <button type="button" class="btn btn-secondary btn-sm" [disabled]="!s.scans.length" (click)="exportCsv(s)">ייצוא לאקסל</button>
            </div>
            <p *ngIf="!s.scans.length" class="empty">אין סריקות{{ s.date ? ' בתאריך הזה' : '' }}.</p>
            <table *ngIf="s.scans.length" class="scans-table">
              <thead><tr><th>תלמידה</th><th>כיתה</th><th>תאריך</th><th>שעה</th><th></th></tr></thead>
              <tbody>
                <tr *ngFor="let row of s.scans">
                  <td>{{ row.name }}</td>
                  <td>{{ row.class_name || '' }}</td>
                  <td>{{ row.scan_date }}</td>
                  <td>{{ timeOf(row.scanned_at) }}</td>
                  <td><button *ngIf="canEdit()" type="button" class="link-btn" (click)="removeScan(b.id, row.id)">ביטול</button></td>
                </tr>
              </tbody>
            </table>
          </ng-container>
        </div>
      </div>
    </div>
  </div>
</div>
`,
  styles: [`
.admin-card { max-width: 900px; }
.import-hint { font-size: .85rem; color: var(--text-muted); line-height: 1.7; margin: 8px 0 14px; }
.field-label { font-size: 0.82rem; font-weight: 700; color: var(--text-muted); display: grid; gap: 5px; }
.field-label.grow { flex: 1; min-width: 200px; }
.admin-input { border: 1.5px solid var(--border); border-radius: 8px; padding: 9px 12px; font: inherit; background: var(--surface, #fff);
  color: var(--text); box-sizing: border-box; }
.admin-input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-light); }
.add-row { display: flex; flex-wrap: wrap; gap: 10px; align-items: end; margin-bottom: 12px; }
.import-status { margin: 8px 0; padding: 10px 14px; border-radius: 10px; font-size: .9rem; }
.import-status.success { background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; }
.import-status.error { background: #fef2f2; color: #991b1b; border: 1px solid #fecaca; }
.empty { color: var(--text-muted); font-size: .88rem; margin: 8px 0; }
.barcode-list { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
.barcode-item { display: flex; gap: 16px; align-items: flex-start; border: 1.5px solid var(--border); border-radius: 12px; padding: 12px 16px;
  background: var(--surface, #fff); }
.barcode-item.inactive { opacity: .65; }
.barcode-img { width: 170px; height: 60px; object-fit: contain; background: #fff; border: 1px solid var(--border); border-radius: 6px; flex-shrink: 0; }
.barcode-body { flex: 1; min-width: 0; display: grid; gap: 6px; }
.barcode-name { font-weight: 700; font-size: 1rem; }
.barcode-desc { font-size: .88rem; color: var(--text-muted); }
.barcode-meta { font-size: .8rem; color: var(--text-muted); }
.code { font-family: monospace; direction: ltr; unicode-bidi: embed; }
.badge { font-size: .72rem; font-weight: 700; background: var(--surface-2); border: 1px solid var(--border); border-radius: 999px; padding: 1px 8px; margin-inline-start: 6px; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; }
.btn-sm { padding: 5px 12px; font-size: .8rem; }
.btn:disabled { opacity: .55; cursor: not-allowed; }
.btn-danger-soft { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
.edit-fields { display: grid; gap: 6px; }
.scans { margin-top: 4px; }
.scans-head { display: flex; gap: 10px; align-items: end; justify-content: space-between; margin: 6px 0; }
.scans-table { width: 100%; border-collapse: collapse; font-size: .86rem; }
.scans-table th, .scans-table td { padding: 6px 8px; border-bottom: 1px solid var(--border); text-align: start; }
.scans-table th { font-size: .76rem; color: var(--text-muted); }
.link-btn { background: none; border: 0; color: var(--text-muted); cursor: pointer; font: inherit; font-size: .78rem; }
.link-btn:hover { color: var(--danger); }
@media (max-width: 640px) { .barcode-item { flex-direction: column; } }
`]
})
export class CustomBarcodesManagerComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  barcodes = signal<CustomBarcode[]>([]);
  loading = signal(true);
  saving = signal(false);
  message = signal('');
  error = signal('');
  editingId = signal<number | null>(null);
  scansFor = signal<CustomBarcodeScans | null>(null);

  newName = '';
  newDescription = '';
  editName = '';
  editDescription = '';

  ngOnInit() { this.load(); }

  canCreate() { return this.can('create'); }
  canEdit() { return this.can('edit'); }
  canDelete() { return this.can('delete'); }
  private can(action: 'create' | 'edit' | 'delete') {
    return this.auth.user()?.role === 'admin' || this.auth.hasPermission('attendance', action);
  }

  barcodeUrl(code: string) { return this.api.getAttendanceBarcodeUrl(code); }

  load() {
    this.api.getCustomBarcodes().subscribe({
      next: list => { this.barcodes.set(list); this.loading.set(false); },
      error: e => { this.loading.set(false); this.error.set(e.error?.error || 'שגיאה בטעינת הברקודים'); }
    });
  }

  private flash(text: string) {
    this.error.set('');
    this.message.set(text);
    setTimeout(() => this.message.set(''), 3000);
  }

  create() {
    const name = this.newName.trim();
    if (!name || this.saving()) return;
    this.saving.set(true);
    this.api.createCustomBarcode({ name, description: this.newDescription.trim() }).subscribe({
      next: b => {
        this.saving.set(false);
        this.newName = '';
        this.newDescription = '';
        this.flash(`הברקוד "${b.name}" נוסף`);
        this.load();
      },
      error: e => { this.saving.set(false); this.error.set(e.error?.error || 'שגיאה בהוספת הברקוד'); }
    });
  }

  startEdit(b: CustomBarcode) {
    this.editName = b.name;
    this.editDescription = b.description || '';
    this.editingId.set(b.id);
  }

  saveEdit(b: CustomBarcode) {
    this.saving.set(true);
    this.api.updateCustomBarcode(b.id, { name: this.editName.trim(), description: this.editDescription.trim() }).subscribe({
      next: () => { this.saving.set(false); this.editingId.set(null); this.flash('הברקוד עודכן'); this.load(); },
      error: e => { this.saving.set(false); this.error.set(e.error?.error || 'שגיאה בעדכון הברקוד'); }
    });
  }

  toggleActive(b: CustomBarcode) {
    this.api.updateCustomBarcode(b.id, { active: !b.active }).subscribe({
      next: () => { this.flash(b.active ? `הברקוד "${b.name}" הושבת — סריקה שלו לא תירשם` : `הברקוד "${b.name}" הופעל`); this.load(); },
      error: e => this.error.set(e.error?.error || 'שגיאה בעדכון הברקוד')
    });
  }

  remove(b: CustomBarcode) {
    const scans = b.scan_count ? ` וכל ${b.scan_count} הסריקות שלו` : '';
    if (!window.confirm(`למחוק את הברקוד "${b.name}"${scans}? לא ניתן לשחזר. ברקודים מודפסים יפסיקו לעבוד.`)) return;
    this.api.deleteCustomBarcode(b.id).subscribe({
      next: () => {
        if (this.scansFor()?.barcode.id === b.id) this.scansFor.set(null);
        this.flash(`הברקוד "${b.name}" נמחק`);
        this.load();
      },
      error: e => this.error.set(e.error?.error || 'שגיאה במחיקת הברקוד')
    });
  }

  toggleScans(b: CustomBarcode) {
    if (this.scansFor()?.barcode.id === b.id) { this.scansFor.set(null); return; }
    this.loadScans(b.id, '');
  }

  loadScans(id: number, date: string) {
    this.api.getCustomBarcodeScans(id, date || undefined).subscribe({
      next: r => this.scansFor.set(r),
      error: e => this.error.set(e.error?.error || 'שגיאה בטעינת הסריקות')
    });
  }

  removeScan(barcodeId: number, scanId: number) {
    this.api.deleteCustomBarcodeScan(barcodeId, scanId).subscribe({
      next: () => { this.loadScans(barcodeId, this.scansFor()?.date || ''); this.load(); },
      error: e => this.error.set(e.error?.error || 'שגיאה בביטול הסריקה')
    });
  }

  timeOf(scannedAt: string) {
    // scanned_at נשמר ב־UTC (datetime('now') של SQLite)
    const date = new Date(`${scannedAt.replace(' ', 'T')}Z`);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
  }

  exportCsv(s: CustomBarcodeScans) {
    const cell = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['תלמידה', 'תעודת זהות', 'כיתה', 'תאריך', 'שעה'],
      ...s.scans.map(r => [r.name, r.id_number, r.class_name || '', r.scan_date, this.timeOf(r.scanned_at)])];
    const blob = new Blob(['\ufeff' + rows.map(r => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${s.barcode.name}${s.date ? ' ' + s.date : ''}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  }

  /** דף A4 עם הברקוד בגדול — לתלייה בכניסה לכנס, ליד שולחן החלוקה וכו'. */
  printPage(b: CustomBarcode) {
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) { window.alert('חלון ההדפסה נחסם. אפשרי חלונות קופצים לאתר ונסי שוב.'); return; }
    const url = new URL(this.barcodeUrl(b.code), window.location.origin).href;
    win.document.write(`<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><title>${escapeHtml(b.name)}</title>
<style>
  @page { size: A4; margin: 15mm; }
  body { font-family: Arial, sans-serif; text-align: center; margin: 0; padding-top: 30mm; }
  h1 { font-size: 34pt; margin: 0 0 6mm; }
  p { font-size: 15pt; color: #444; margin: 0 0 14mm; }
  img { width: 150mm; height: auto; image-rendering: pixelated; }
  .code { font-family: monospace; font-size: 16pt; letter-spacing: 2px; margin-top: 4mm; direction: ltr; }
</style></head>
<body>
  <h1>${escapeHtml(b.name)}</h1>
  ${b.description ? `<p>${escapeHtml(b.description)}</p>` : ''}
  <img src="${escapeHtml(url)}" alt="" onload="setTimeout(() => window.print(), 150)">
  <div class="code">${escapeHtml(b.code)}</div>
</body></html>`);
    win.document.close();
  }

  printLabels(b: CustomBarcode) {
    const label = { title: b.name, subtitle: b.description || undefined, code: b.code,
      barcodeUrl: new URL(this.barcodeUrl(b.code), window.location.origin).href };
    printA4LabelSheet(Array.from({ length: 24 }, () => label), `מדבקות — ${b.name}`);
  }
}
