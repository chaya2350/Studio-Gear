import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ApiService } from '../../services/api.service';

const TYPE_OPTIONS = [
  { value: 'all', label: 'הכל' },
  { value: 'students', label: 'תלמידות' },
  { value: 'equipment', label: 'ציוד' },
  { value: 'teachers', label: 'מורות' },
  { value: 'exams', label: 'מבחנים' },
  { value: 'events', label: 'אירועים' },
];

const YEAR_OPTIONS = ['א', 'ב', 'ג', 'ד', 'ה', 'ו'];

@Component({
  selector: 'app-advanced-search',
  imports: [CommonModule, FormsModule, RouterModule],
  template: `
<div class="page">
  <div class="page-header">
    <h1>🔍 חיפוש מתקדם</h1>
  </div>

  <!-- Search Form -->
  <div class="card search-form">
    <div class="form-row">
      <label class="field flex-2">
        <span>מונחי חיפוש</span>
        <input type="text" [(ngModel)]="q" (keydown.enter)="search()" placeholder="שם, ת.ז, ברקוד...">
      </label>
      <label class="field">
        <span>סוג</span>
        <select [(ngModel)]="type">
          <option *ngFor="let t of typeOptions" [value]="t.value">{{ t.label }}</option>
        </select>
      </label>
    </div>

    <div class="form-row" *ngIf="type === 'students' || type === 'all'">
      <label class="field">
        <span>שנה</span>
        <select [(ngModel)]="yearFilter">
          <option value="">כל השנים</option>
          <option *ngFor="let y of yearOptions" [value]="y">שנה {{ y }}</option>
        </select>
      </label>
      <label class="field">
        <span>מסלול</span>
        <input type="text" [(ngModel)]="trackFilter" placeholder="מסלול חיפוש">
      </label>
    </div>

    <div class="form-row" *ngIf="type === 'events' || type === 'exams' || type === 'all'">
      <label class="field">
        <span>מתאריך</span>
        <input type="date" [(ngModel)]="dateFrom">
      </label>
      <label class="field">
        <span>עד תאריך</span>
        <input type="date" [(ngModel)]="dateTo">
      </label>
    </div>

    <div class="form-actions">
      <button class="btn btn-primary" (click)="search()" [disabled]="loading()">
        @if (loading()) { מחפשת... } @else { חיפוש }
      </button>
      <button class="btn btn-secondary" (click)="reset()">נקה</button>
    </div>
  </div>

  <!-- Results -->
  @if (searched()) {
    <div class="results-header">
      @if (results().length === 0) {
        <p class="no-results">לא נמצאו תוצאות</p>
      } @else {
        <p class="results-count">נמצאו {{ results().length }} תוצאות</p>
        
        <!-- Group by type -->
        @for (group of groupedResults(); track group.type) {
          <div class="results-group">
            <h3 class="group-title">{{ group.label }} ({{ group.items.length }})</h3>
            <div class="results-list">
              @for (item of group.items; track item.id || item.id_number) {
                <div class="result-item card" (click)="navigate(item)">
                  <div class="result-icon">{{ group.icon }}</div>
                  <div class="result-content">
                    @switch (item.result_type) {
                      @case ('student') {
                        <strong>{{ item.name }}</strong>
                        <span class="meta">{{ item.id_number }} · שנה {{ item.year }}{{ item.track ? ' · ' + item.track : '' }}</span>
                      }
                      @case ('equipment') {
                        <strong>{{ item.name }}</strong>
                        <span class="meta">{{ item.category }}{{ item.subcategory ? ' › ' + item.subcategory : '' }} · {{ item.barcode }}</span>
                        <span class="status-badge" [class.available]="item.status === 'available'" [class.borrowed]="item.status === 'borrowed'">
                          {{ item.status === 'available' ? 'פנוי' : 'מושאל' }}
                        </span>
                      }
                      @case ('teacher') {
                        <strong>{{ item.name }}</strong>
                        <span class="meta">{{ item.subject }}{{ item.specialization ? ' · ' + item.specialization : '' }}</span>
                        <span *ngIf="!item.active" class="status-badge inactive">לא פעילה</span>
                      }
                      @case ('exam') {
                        <strong>{{ item.name }}</strong>
                        <span class="meta">{{ item.exam_date }}{{ item.track ? ' · ' + item.track : '' }}</span>
                        <span class="meta">{{ item.graded_count }}/{{ item.total_codes }} בוחנים</span>
                      }
                      @case ('event') {
                        <strong>{{ item.title }}</strong>
                        <span class="meta">{{ item.event_date }} · {{ item.category }}</span>
                        <span *ngIf="item.notes" class="meta">{{ item.notes }}</span>
                      }
                    }
                  </div>
                  <div class="result-arrow">←</div>
                </div>
              }
            </div>
          </div>
        }
      }
    </div>
  }
</div>
  `,
  styles: [`
.page { padding: 24px; max-width: 1000px; margin: 0 auto; }
.page-header h1 { font-size: 2rem; margin: 0 0 20px; }

.search-form { padding: 20px; margin-bottom: 24px; }
.form-row { display: flex; gap: 16px; margin-bottom: 16px; flex-wrap: wrap; }
.field { display: grid; gap: 6px; min-width: 160px; }
.field.flex-2 { flex: 2; }
.field span { font-size: 0.82rem; font-weight: 700; color: var(--text-muted); }
.field input, .field select {
  border: 1.5px solid var(--border); border-radius: 8px; padding: 9px 12px;
  font: inherit; font-size: 0.9rem; background: var(--surface-2);
}
.form-actions { display: flex; gap: 12px; margin-top: 4px; }

.results-header { margin-top: 8px; }
.results-count { color: var(--text-muted); margin-bottom: 20px; }
.no-results { color: var(--text-muted); text-align: center; padding: 48px; font-size: 1.1rem; }

.results-group { margin-bottom: 28px; }
.group-title { font-size: 1rem; font-weight: 700; margin: 0 0 12px; color: var(--text-muted); 
  display: flex; align-items: center; gap: 8px; }

.results-list { display: grid; gap: 10px; }
.result-item {
  display: flex; align-items: center; gap: 16px; padding: 14px 16px; cursor: pointer;
  transition: transform 0.1s, box-shadow 0.1s;
}
.result-item:hover { transform: translateY(-1px); box-shadow: 0 4px 16px rgba(0,0,0,0.1); }
.result-icon { font-size: 1.8rem; }
.result-content { flex: 1; }
.result-content strong { display: block; font-size: 1rem; margin-bottom: 4px; }
.meta { display: block; font-size: 0.82rem; color: var(--text-muted); }
.result-arrow { color: var(--text-muted); font-size: 1.2rem; }

.status-badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-size: 0.75rem; margin-top: 4px; }
.status-badge.available { background: #d1fae5; color: #065f46; }
.status-badge.borrowed { background: #fee2e2; color: #991b1b; }
.status-badge.inactive { background: #f3f4f6; color: #6b7280; }
  `]
})
export class AdvancedSearchComponent implements OnInit {
  q = '';
  type = 'all';
  yearFilter = '';
  trackFilter = '';
  dateFrom = '';
  dateTo = '';

  loading = signal(false);
  searched = signal(false);
  results = signal<any[]>([]);

  typeOptions = TYPE_OPTIONS;
  yearOptions = YEAR_OPTIONS;

  constructor(private api: ApiService) {}

  ngOnInit() {}

  reset() {
    this.q = '';
    this.type = 'all';
    this.yearFilter = '';
    this.trackFilter = '';
    this.dateFrom = '';
    this.dateTo = '';
    this.results.set([]);
    this.searched.set(false);
  }

  search() {
    this.loading.set(true);
    this.api.advancedSearch({
      q: this.q,
      type: this.type,
      year: this.yearFilter,
      track: this.trackFilter,
      date_from: this.dateFrom,
      date_to: this.dateTo,
      per_page: 50
    }).subscribe({
      next: data => {
        this.results.set(data.results);
        this.searched.set(true);
        this.loading.set(false);
      },
      error: () => this.loading.set(false)
    });
  }

  groupedResults() {
    const groups = [
      { type: 'student', label: 'תלמידות', icon: '🎓', items: [] as any[] },
      { type: 'equipment', label: 'ציוד', icon: '🎬', items: [] as any[] },
      { type: 'teacher', label: 'מורות', icon: '👩‍🏫', items: [] as any[] },
      { type: 'exam', label: 'מבחנים', icon: '📝', items: [] as any[] },
      { type: 'event', label: 'אירועים', icon: '📅', items: [] as any[] },
    ];

    for (const item of this.results()) {
      const group = groups.find(g => g.type === item.result_type);
      if (group) group.items.push(item);
    }

    return groups.filter(g => g.items.length > 0);
  }

  navigate(item: any) {
    switch (item.result_type) {
      case 'student': window.location.href = `/students/${item.id_number}`; break;
      case 'equipment': window.location.href = `/equipment/${item.id}`; break;
      case 'teacher': window.location.href = `/teachers/${item.id}`; break;
      case 'exam': window.location.href = `/exams/${item.id}/edit`; break;
      case 'event': window.location.href = `/calendar/events/${item.id}`; break;
    }
  }
}
