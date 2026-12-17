import { CommonModule } from '@angular/common';
import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Student } from '../../models';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';

@Component({
  selector: 'app-graduates',
  imports: [CommonModule, FormsModule],
  template: `
    <div class="page-header">
      <div>
        <h1>בוגרות</h1>
        <p class="subtitle">פרטי קשר וכתובת עדכנית · {{ graduates().length }} בוגרות</p>
      </div>
      <input class="grad-search" type="search" [(ngModel)]="query" placeholder="חיפוש לפי שם, מסלול או עיר" aria-label="חיפוש בוגרות">
    </div>

    <div *ngIf="loading()" class="import-status importing" role="status" aria-label="טעינת בוגרות">
      <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    </div>
    <div *ngIf="loadError()" class="alert alert-error" role="alert">{{ loadError() }}</div>
    <div *ngIf="saveError()" class="alert alert-error" role="alert">{{ saveError() }}</div>
    <div *ngIf="!loading() && !graduates().length" class="room-default-empty">עדיין אין בוגרות.</div>

    <div class="grad-grid">
      <article *ngFor="let graduate of filtered()" class="grad-card">
        <header class="grad-head">
          <span class="grad-avatar" aria-hidden="true">{{ initials(graduate) }}</span>
          <div class="grad-names">
            <h2>{{ graduate.married_name || graduate.name }}</h2>
            <span *ngIf="graduate.married_name" class="grad-maiden">לבית {{ familyName(graduate.name) }}</span>
          </div>
        </header>
        <div class="grad-tags">
          @if (graduate.graduate_year) {
            <span class="grad-tag grad-tag--year" title="לפי הקידום האחרון לבוגרות במערכת">מחזור {{ graduate.graduate_year }}</span>
          }
          <span *ngIf="graduate.track" class="grad-tag">{{ graduate.track }}</span>
        </div>
        <ul class="grad-info">
          <li><span>נייד</span><a *ngIf="graduate.personal_phone; else none" [href]="'tel:' + graduate.personal_phone" dir="ltr">{{ graduate.personal_phone }}</a></li>
          <li><span>בית</span><a *ngIf="graduate.phone; else none" [href]="'tel:' + graduate.phone" dir="ltr">{{ graduate.phone }}</a></li>
          <li><span>אבא</span><b dir="ltr">{{ graduate.extra_data?.['נייד אבא'] || '—' }}</b></li>
          <li><span>אמא</span><b dir="ltr">{{ graduate.extra_data?.['נייד אמא'] || '—' }}</b></li>
          <li class="grad-wide"><span>הורים</span><b>{{ graduate.address || '—' }}</b></li>
        </ul>
        <ng-template #none><b>—</b></ng-template>
        <div class="grad-address">
          <input [(ngModel)]="graduate.graduate_address" [disabled]="!auth.hasPermission('students', 'edit')"
                 placeholder="כתובת הבוגרת כיום" aria-label="כתובת הבוגרת כיום">
          <button type="button" class="grad-save"
                  [disabled]="savingAddress() === graduate.id_number || !auth.hasPermission('students', 'edit')"
                  [attr.aria-label]="savingAddress() === graduate.id_number ? 'שומרת כתובת' : 'שמירת כתובת'"
                  (click)="saveAddress(graduate)">
            {{ savedId() === graduate.id_number ? '✓' : (savingAddress() === graduate.id_number ? '...' : 'שמירה') }}
          </button>
        </div>
      </article>
    </div>
  `,
  styles: [`
    :host { display: block; }
    .page-header { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; }
    .grad-search { min-width: 240px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--text); font: inherit; }
    .grad-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 14px; margin-top: 12px; }
    .grad-card { background: var(--surface); border: 1px solid var(--border); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 10px; box-shadow: 0 1px 2px rgba(15,23,42,.04); transition: box-shadow .15s, transform .15s; }
    .grad-card:hover { box-shadow: 0 6px 18px rgba(15,23,42,.08); transform: translateY(-1px); }
    .grad-head { display: flex; align-items: center; gap: 10px; }
    .grad-avatar { flex: none; width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: .85rem; color: #fff; background: linear-gradient(135deg, var(--primary, #0B7F78), #6366f1); }
    .grad-names { min-width: 0; }
    .grad-names h2 { margin: 0; font-size: .98rem; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .grad-maiden { font-size: .75rem; color: var(--text-muted); }
    .grad-tags { display: flex; flex-wrap: wrap; gap: 6px; }
    .grad-tag { font-size: .72rem; font-weight: 600; padding: 2px 9px; border-radius: 999px; background: var(--surface-2, #f1f5f9); color: var(--text-muted); }
    .grad-tag--year { background: rgba(13,148,136,.12); color: var(--primary, #0B7F78); }
    .grad-info { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; font-size: .8rem; }
    .grad-info li { display: flex; flex-direction: column; min-width: 0; }
    .grad-info li.grad-wide { grid-column: 1 / -1; }
    .grad-info span { font-size: .68rem; color: var(--text-muted); }
    .grad-info b, .grad-info a { font-weight: 500; color: var(--text); text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: right; }
    .grad-info a:hover { color: var(--primary, #0B7F78); }
    .grad-address { display: flex; gap: 6px; margin-top: auto; }
    .grad-address input { flex: 1; min-width: 0; padding: 6px 9px; font: inherit; font-size: .8rem; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-2, #f8fafc); color: var(--text); }
    .grad-save { flex: none; padding: 6px 12px; font: inherit; font-size: .78rem; font-weight: 600; border: 0; border-radius: 8px; background: var(--primary, #0B7F78); color: #fff; cursor: pointer; }
    .grad-save:disabled { opacity: .55; cursor: default; }
  `],
})
export class GraduatesComponent {
  graduates = signal<Student[]>([]);
  loading = signal(false);
  loadError = signal('');
  saveError = signal('');
  savedId = signal('');
  savingAddress = signal('');
  query = '';

  filtered(): Student[] {
    const q = this.query.trim();
    const list = this.graduates().filter(g => !q || [g.name, g.married_name, g.track, g.address, g.graduate_address]
      .some(v => String(v || '').includes(q)));
    return list.sort((a, b) => Number(b.graduate_year || 0) - Number(a.graduate_year || 0) || a.name.localeCompare(b.name, 'he'));
  }

  familyName(name: string): string {
    return String(name || '').trim().split(/\s+/)[0] || '';
  }

  initials(graduate: Student): string {
    const parts = String(graduate.name || '').trim().split(/\s+/);
    return ((parts[1] || '').charAt(0) + (parts[0] || '').charAt(0)) || '?';
  }

  constructor(private api: ApiService, public auth: AuthService) {
    this.loadGraduates();
  }

  loadGraduates() {
    this.loading.set(true);
    this.loadError.set('');
    this.api.getStudents().subscribe({
      next: students => {
        this.graduates.set(students.filter(student => student.year === 'בוגרות'));
        this.loading.set(false);
      },
      error: error => {
        this.loading.set(false);
        this.loadError.set(error.error?.error || 'טעינת רשימת הבוגרות נכשלה');
      }
    });
  }

  /** מספר שנים שעברו מאז שנת הגמר */
  yearsSince(graduationYear: number): number {
    return Math.max(0, new Date().getFullYear() - Number(graduationYear));
  }

  saveAddress(graduate: Student) {
    this.savingAddress.set(graduate.id_number);
    this.saveError.set('');
    this.savedId.set('');
    this.api.updateStudent(graduate.id_number, {
      name: graduate.name,
      graduate_address: graduate.graduate_address
    }).subscribe({
      next: () => {
        this.savingAddress.set('');
        this.savedId.set(graduate.id_number);
      },
      error: error => {
        this.savingAddress.set('');
        this.saveError.set(error.error?.error || 'שמירת כתובת הבוגרת נכשלה');
      }
    });
  }
}
