import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-backups',
  imports: [CommonModule, FormsModule],
  template: `
<div class="page">
  <div class="page-header">
    <h1>💾 גיבויים ושחזור</h1>
    <p class="page-subtitle">ניהול גיבויים של מסד הנתונים</p>
  </div>

  <div class="actions-bar">
    <button class="btn btn-primary" (click)="createBackup()" [disabled]="creating()">
      @if (creating()) { 🔄 יוצרת גיבוי... } @else { ➕ צור גיבוי עכשיו }
    </button>
    <button class="btn btn-secondary" (click)="loadBackups()">🔄 רענן</button>
    <span class="backup-info">עד 30 גיבויים נשמרים. גיבוי אוטומטי מתבצע כל יום בשעה 02:00.</span>
  </div>

  @if (message()) {
    <div class="alert" [class.alert-success]="!messageIsError()" [class.alert-danger]="messageIsError()">
      {{ message() }}
    </div>
  }

  @if (loading()) {
    <div class="loading-state">טוענת גיבויים...</div>
  } @else if (!backups().length) {
    <div class="empty-state">
      <div class="empty-icon">💾</div>
      <p>אין גיבויים עדיין</p>
    </div>
  } @else {
    <div class="backups-table card">
      <table>
        <thead>
          <tr>
            <th>תאריך</th>
            <th>גודל DB</th>
            <th>קבצים</th>
            <th>גודל כולל</th>
            <th>פעולות</th>
          </tr>
        </thead>
        <tbody>
          @for (b of backups(); track b.name) {
            <tr>
              <td>
                <strong>{{ b.date }}</strong>
                @if (b === backups()[0]) {
                  <span class="badge badge-primary">עדכני</span>
                }
              </td>
              <td>{{ b.db_size_formatted }}</td>
              <td>{{ b.file_count }} קבצים</td>
              <td>{{ b.total_size_formatted }}</td>
              <td>
                <div class="row-actions">
                  <button class="btn btn-sm btn-warning"
                    (click)="confirmRestore(b.name)"
                    [disabled]="restoring() === b.name">
                    @if (restoring() === b.name) { 🔄 משחזרת... } @else { ♻️ שחזר }
                  </button>
                  <button class="btn btn-sm btn-danger"
                    (click)="confirmDelete(b.name)"
                    [disabled]="!!restoring()">
                    🗑️ מחק
                  </button>
                </div>
              </td>
            </tr>
          }
        </tbody>
      </table>
    </div>
  }

  <!-- Restore Confirm Dialog -->
  @if (showRestoreConfirm()) {
    <div class="modal-backdrop">
      <div class="modal card">
        <div class="modal-header">
          <h3>⚠️ שחזור גיבוי</h3>
        </div>
        <div class="modal-body">
          <p><strong>שחזור גיבוי מ-{{ showRestoreConfirm() }}</strong></p>
          <p class="text-warning">פעולה זו תדרוס את <strong>כל הנתונים הנוכחיים</strong> ותחליף אותם בנתונים מהגיבוי.</p>
          <p>לאחר השחזור, יש להפעיל מחדש את השרת.</p>
          <p class="text-muted">הפעולה אינה הפיכה. ודאי שיש לך גיבוי עדכני לפני שתמשיכי.</p>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" (click)="showRestoreConfirm.set(null)">ביטול</button>
          <button class="btn btn-danger" (click)="doRestore()">כן, שחזרי</button>
        </div>
      </div>
    </div>
  }
</div>
  `,
  styles: [`
.page { padding: 24px; max-width: 900px; margin: 0 auto; }
.page-header { margin-bottom: 20px; }
.page-header h1 { font-size: 2rem; margin: 0 0 8px; }
.page-subtitle { color: var(--text-muted); margin: 0; }
.actions-bar { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; flex-wrap: wrap; }
.backup-info { font-size: 0.85rem; color: var(--text-muted); }
.alert { padding: 12px 16px; border-radius: 8px; margin-bottom: 16px; }
.alert-success { background: #d1fae5; color: #065f46; }
.alert-danger { background: #fee2e2; color: #991b1b; }
.loading-state { text-align: center; padding: 48px; color: var(--text-muted); }
.empty-state { text-align: center; padding: 60px; color: var(--text-muted); }
.empty-icon { font-size: 3rem; margin-bottom: 12px; }
.backups-table { overflow: auto; }
table { width: 100%; border-collapse: collapse; }
th, td { padding: 10px 14px; text-align: right; border-bottom: 1px solid var(--border); }
th { font-weight: 700; background: var(--surface-2); font-size: 0.85rem; }
.badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 0.75rem; margin-inline-start: 8px; }
.badge-primary { background: var(--primary-light); color: var(--primary); }
.row-actions { display: flex; gap: 8px; }
.btn-sm { padding: 5px 10px; font-size: 0.8rem; }
.btn-warning { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
.btn-warning:hover { background: #fde68a; }
.btn-danger { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
.btn-danger:hover { background: #fecaca; }
.modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.5); display: flex; align-items: center; justify-content: center; z-index: 1000; }
.modal { max-width: 480px; width: 90%; }
.modal-header { padding: 16px 20px; border-bottom: 1px solid var(--border); }
.modal-header h3 { margin: 0; }
.modal-body { padding: 20px; }
.modal-body p { margin: 0 0 12px; }
.text-warning { color: #92400e; }
.text-muted { color: var(--text-muted); font-size: 0.9rem; }
.modal-footer { padding: 12px 20px; border-top: 1px solid var(--border); display: flex; gap: 10px; justify-content: flex-end; }
  `]
})
export class BackupsComponent implements OnInit {
  loading = signal(false);
  creating = signal(false);
  restoring = signal<string | null>(null);
  backups = signal<any[]>([]);
  message = signal<string | null>(null);
  messageIsError = signal(false);
  showRestoreConfirm = signal<string | null>(null);

  constructor(private api: ApiService) {}

  ngOnInit() { this.loadBackups(); }

  loadBackups() {
    this.loading.set(true);
    this.api.getBackups().subscribe({
      next: list => { this.backups.set(list); this.loading.set(false); },
      error: () => this.loading.set(false)
    });
  }

  createBackup() {
    this.creating.set(true);
    this.api.createBackupNow().subscribe({
      next: result => {
        this.creating.set(false);
        this.showMessage(result.created ? 'גיבוי נוצר בהצלחה' : 'גיבוי קיים לתאריך זה', false);
        this.loadBackups();
      },
      error: err => {
        this.creating.set(false);
        this.showMessage(err.error?.error || 'שגיאה ביצירת גיבוי', true);
      }
    });
  }

  confirmRestore(name: string) { this.showRestoreConfirm.set(name); }

  doRestore() {
    const name = this.showRestoreConfirm();
    if (!name) return;
    this.showRestoreConfirm.set(null);
    this.restoring.set(name);
    this.api.restoreBackup(name).subscribe({
      next: result => {
        this.restoring.set(null);
        this.showMessage(result.message || 'שחזור הושלם. הפעילי מחדש את השרת.', false);
      },
      error: err => {
        this.restoring.set(null);
        this.showMessage(err.error?.error || 'שגיאה בשחזור', true);
      }
    });
  }

  confirmDelete(name: string) {
    if (!confirm(`למחוק את הגיבוי מ-${name}?`)) return;
    this.api.deleteBackup(name).subscribe({
      next: () => { this.showMessage('הגיבוי נמחק', false); this.loadBackups(); },
      error: err => this.showMessage(err.error?.error || 'שגיאה במחיקה', true)
    });
  }

  private showMessage(msg: string, isError: boolean) {
    this.message.set(msg);
    this.messageIsError.set(isError);
    setTimeout(() => this.message.set(null), 5000);
  }
}
