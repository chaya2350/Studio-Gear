import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { FeeCandidate, FeeSummary, FeesService } from '../../services/fees.service';
import { AuthService } from '../../services/auth.service';
import { FeeGroup, FeeTarget, formatShekels, targetKey, targetLabel } from '../../utils/fees';
import { toStudyYear } from '../approvals/study-year';

interface TrackGroups { track: string; groups: FeeGroup[]; }

@Component({
  selector: 'app-fees',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<div class="page-header">
  <div>
    <h1>תשלומים</h1>
    <p class="subtitle">תשלומי תלמידות — פרקטיקום, סיורים, חומרים וכו'. מעקב מי שילמה ומי עדיין חייבת.</p>
  </div>
  <button *ngIf="auth.hasPermission('fees', 'create') && !creating()" class="btn btn-primary" (click)="openCreate()">+ תשלום חדש</button>
</div>

<!-- יצירת תשלום -->
<div *ngIf="creating()" class="card create-card">
  <div class="section-title">תשלום חדש</div>
  <div class="form-row">
    <label class="form-group grow">
      <span>שם התשלום *</span>
      <input [(ngModel)]="title" placeholder="לדוגמה: פרקטיקום תשפ״ז" maxlength="120">
    </label>
    <label class="form-group amount">
      <span>סכום לתלמידה (₪) *</span>
      <input type="number" min="1" step="0.01" [(ngModel)]="amount" placeholder="350">
    </label>
  </div>
  <label class="form-group">
    <span>הערה</span>
    <input [(ngModel)]="description" placeholder="אופציונלי — יופיע בדף התשלום">
  </label>

  <div class="sub-title">מי צריכה לשלם?</div>
  <p class="hint">בחרי מסלולים ושנים. אחר כך אפשר להוריד תלמידות מהרשימה או להוסיף תלמידות בודדות.</p>
  <div *ngIf="groupsError()" class="alert alert-error">{{ groupsError() }}</div>
  <div class="tracks">
    <div *ngFor="let t of tracks()" class="track-box">
      <label class="track-name">
        <input type="checkbox" [checked]="trackState(t) === 'all'" [indeterminate]="trackState(t) === 'some'" (change)="toggleTrack(t)">
        {{ t.track }}
      </label>
      <div class="years">
        <label *ngFor="let g of t.groups" class="year-chip" [class.on]="isSelected(g)">
          <input type="checkbox" [checked]="isSelected(g)" (change)="toggleGroup(g)">
          {{ g.year ? yearLabel(g.year) : 'ללא שנה' }} <small>({{ g.count }})</small>
        </label>
      </div>
    </div>
  </div>

  <div class="add-student">
    <label class="form-group grow">
      <span>הוספת תלמידה בודדת</span>
      <input [(ngModel)]="studentQuery" (input)="searchStudents()" placeholder="שם משפחה / שם פרטי / ת.ז." autocomplete="off">
    </label>
    <div *ngIf="searchResults().length" class="suggestions">
      <button type="button" *ngFor="let s of searchResults()" class="suggestion" (click)="includeStudent(s)">
        <strong>{{ s.name }}</strong> <span>{{ s.id_number }} · {{ s.track }} {{ yearLabel(s.year || '') }}</span>
      </button>
    </div>
  </div>

  <div class="preview">
    <div class="preview-head">
      <strong>{{ preview().length }} תלמידות</strong>
      <span *ngIf="preview().length && amountValue() > 0">· סה״כ {{ money(preview().length * amountValue()) }}</span>
      <span *ngIf="selectedLabels().length" class="muted">· {{ selectedLabels().join(', ') }}</span>
    </div>
    <div *ngIf="excluded().length" class="excluded">
      הוסרו:
      <button type="button" *ngFor="let s of excluded()" class="chip" (click)="restoreStudent(s)" title="החזרה לרשימה">{{ s.name }} ↺</button>
    </div>
    <div class="preview-list" *ngIf="preview().length; else noPreview">
      <div *ngFor="let s of preview()" class="preview-item">
        <span>{{ s.name }} <small class="muted">{{ s.track }} {{ yearLabel(s.year || '') }}</small></span>
        <button type="button" class="remove" (click)="excludeStudent(s)" [attr.aria-label]="'הסרת ' + s.name">✕</button>
      </div>
    </div>
    <ng-template #noPreview><p class="muted">עדיין לא נבחרו תלמידות.</p></ng-template>
  </div>

  <p *ngIf="createError()" class="alert alert-error">{{ createError() }}</p>
  <div class="actions">
    <button class="btn btn-primary" (click)="create()" [disabled]="saving()">
      {{ saving() ? 'שומרת...' : 'יצירת התשלום' }}
    </button>
    <button class="btn btn-secondary" (click)="creating.set(false)" [disabled]="saving()">ביטול</button>
  </div>
</div>

<!-- רשימת תשלומים -->
<div *ngIf="loadError()" class="alert alert-error">{{ loadError() }}</div>
<div *ngIf="!fees().length && !loading() && !loadError()" class="empty-state">
  <p>עדיין אין תשלומים.</p>
</div>
<div class="fee-grid">
  <a *ngFor="let f of fees()" class="card fee-card" [routerLink]="['/fees', f.id]">
    <div class="fee-title">{{ f.title }}</div>
    <div class="fee-amount">{{ money(f.amount) }} לתלמידה</div>
    <div class="progress" [attr.aria-label]="'שילמו ' + f.paid_count + ' מתוך ' + f.student_count">
      <div class="bar" [style.width.%]="f.expected ? (f.collected / f.expected) * 100 : 0"></div>
    </div>
    <div class="fee-stats">
      <span>שילמו {{ f.paid_count }}/{{ f.student_count }}</span>
      <span>נגבה {{ money(f.collected) }}</span>
      <span [class.open]="f.outstanding > 0">נותר {{ money(f.outstanding) }}</span>
    </div>
  </a>
</div>
`,
  styles: [`
    .create-card { margin-bottom: 20px; }
    .section-title { font-weight: 800; font-size: 1.05rem; margin-bottom: 12px; }
    .sub-title { font-weight: 800; margin: 16px 0 4px; }
    .hint, .muted { color: var(--text-muted); font-size: .85rem; }
    .form-row { display: flex; gap: 12px; flex-wrap: wrap; }
    .grow { flex: 1; min-width: 220px; }
    .amount { width: 180px; }
    .tracks { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 10px; margin: 10px 0; }
    .track-box { border: 1px solid var(--border); border-radius: var(--radius-sm); padding: 10px 12px; }
    .track-name { display: flex; gap: 8px; align-items: center; font-weight: 700; cursor: pointer; }
    .years { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .year-chip { display: inline-flex; gap: 4px; align-items: center; border: 1px solid var(--border); border-radius: 999px; padding: 3px 10px; cursor: pointer; font-size: .85rem; }
    .year-chip.on { background: var(--primary-light); border-color: var(--primary); color: var(--primary); }
    .year-chip input { margin: 0; }
    .add-student { position: relative; max-width: 460px; }
    .suggestions { position: absolute; top: 100%; right: 0; left: 0; z-index: 20; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-sm); box-shadow: var(--shadow-lg); }
    .suggestion { display: flex; justify-content: space-between; width: 100%; border: 0; background: none; padding: 8px 12px; cursor: pointer; font: inherit; text-align: right; }
    .suggestion:hover { background: var(--primary-light); }
    .suggestion span { color: var(--text-muted); font-size: .8rem; }
    .preview { margin-top: 14px; border-top: 1px solid var(--border); padding-top: 12px; }
    .preview-head { margin-bottom: 8px; }
    .excluded { margin-bottom: 8px; font-size: .85rem; }
    .chip { border: 1px dashed var(--border); background: var(--surface-2); border-radius: 999px; padding: 2px 10px; margin: 2px; cursor: pointer; font: inherit; font-size: .8rem; }
    .preview-list { max-height: 260px; overflow: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 4px 12px; }
    .preview-item { display: flex; justify-content: space-between; align-items: center; padding: 3px 0; border-bottom: 1px solid var(--border); font-size: .9rem; }
    .remove { border: 0; background: none; cursor: pointer; color: var(--text-light); }
    .remove:hover { color: var(--danger); }
    .actions { display: flex; gap: 8px; margin-top: 14px; }
    .fee-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
    .fee-card { text-decoration: none; color: inherit; display: block; transition: transform var(--transition); }
    .fee-card:hover { transform: translateY(-2px); }
    .fee-title { font-weight: 800; font-size: 1.05rem; }
    .fee-amount { color: var(--text-muted); font-size: .9rem; margin: 2px 0 10px; }
    .progress { height: 8px; background: var(--surface-2); border-radius: 999px; overflow: hidden; }
    .bar { height: 100%; background: var(--grad-primary, var(--primary)); }
    .fee-stats { display: flex; justify-content: space-between; gap: 6px; margin-top: 8px; font-size: .82rem; color: var(--text-muted); }
    .fee-stats .open { color: var(--danger); font-weight: 700; }
  `],
})
export class FeesComponent implements OnInit, OnDestroy {
  fees = signal<FeeSummary[]>([]);
  loading = signal(true);
  loadError = signal('');

  creating = signal(false);
  saving = signal(false);
  createError = signal('');
  groupsError = signal('');
  title = '';
  amount: number | null = null;
  description = '';

  groups = signal<FeeGroup[]>([]);
  selected = signal<Map<string, FeeTarget>>(new Map());
  included = signal<FeeCandidate[]>([]);
  excluded = signal<FeeCandidate[]>([]);
  preview = signal<FeeCandidate[]>([]);
  studentQuery = '';
  searchResults = signal<FeeCandidate[]>([]);

  tracks = computed<TrackGroups[]>(() => {
    const byTrack = new Map<string, FeeGroup[]>();
    for (const g of this.groups()) {
      if (!byTrack.has(g.track)) byTrack.set(g.track, []);
      byTrack.get(g.track)!.push(g);
    }
    return [...byTrack.entries()].map(([track, groups]) => ({ track, groups }));
  });
  selectedLabels = computed(() => [...this.selected().values()].map(t => targetLabel(t, y => toStudyYear(y))));

  private previewTimer: ReturnType<typeof setTimeout> | undefined;
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private feesApi: FeesService, public auth: AuthService, private router: Router) {}

  ngOnInit() { this.load(); }

  ngOnDestroy() {
    clearTimeout(this.previewTimer);
    clearTimeout(this.searchTimer);
  }

  load() {
    this.loading.set(true);
    this.feesApi.list().subscribe({
      next: list => { this.fees.set(list); this.loading.set(false); this.loadError.set(''); },
      error: e => { this.loading.set(false); this.loadError.set(e.error?.error || 'טעינת התשלומים נכשלה'); },
    });
  }

  openCreate() {
    this.creating.set(true);
    this.title = ''; this.amount = null; this.description = '';
    this.selected.set(new Map()); this.included.set([]); this.excluded.set([]); this.preview.set([]);
    this.createError.set('');
    this.feesApi.groups().subscribe({
      next: groups => this.groups.set(groups),
      error: e => this.groupsError.set(e.error?.error || 'טעינת המסלולים נכשלה'),
    });
  }

  yearLabel(year: string) { return toStudyYear(year); }
  money(value: number) { return formatShekels(value); }
  amountValue() { return Number(this.amount) || 0; }

  isSelected(g: FeeGroup) { return this.selected().has(targetKey(g)); }

  trackState(t: TrackGroups): 'all' | 'some' | 'none' {
    const count = t.groups.filter(g => this.isSelected(g)).length;
    return count === 0 ? 'none' : count === t.groups.length ? 'all' : 'some';
  }

  toggleGroup(g: FeeGroup) {
    const next = new Map(this.selected());
    if (next.has(targetKey(g))) next.delete(targetKey(g)); else next.set(targetKey(g), { track: g.track, year: g.year });
    this.selected.set(next);
    this.refreshPreview();
  }

  toggleTrack(t: TrackGroups) {
    const next = new Map(this.selected());
    const selectAll = this.trackState(t) !== 'all';
    for (const g of t.groups) {
      if (selectAll) next.set(targetKey(g), { track: g.track, year: g.year }); else next.delete(targetKey(g));
    }
    this.selected.set(next);
    this.refreshPreview();
  }

  searchStudents() {
    clearTimeout(this.searchTimer);
    const q = this.studentQuery.trim();
    if (q.length < 2) { this.searchResults.set([]); return; }
    this.searchTimer = setTimeout(() => this.feesApi.searchStudents(q).subscribe({
      next: list => this.searchResults.set(list.filter(s => !this.preview().some(p => p.id === s.id))),
      error: () => this.searchResults.set([]),
    }), 250);
  }

  includeStudent(s: FeeCandidate) {
    this.excluded.update(list => list.filter(x => x.id !== s.id));
    if (!this.included().some(x => x.id === s.id)) this.included.update(list => [...list, s]);
    this.studentQuery = '';
    this.searchResults.set([]);
    this.refreshPreview();
  }

  excludeStudent(s: FeeCandidate) {
    this.included.update(list => list.filter(x => x.id !== s.id));
    if (!this.excluded().some(x => x.id === s.id)) this.excluded.update(list => [...list, s]);
    this.preview.update(list => list.filter(x => x.id !== s.id));
    this.refreshPreview();
  }

  restoreStudent(s: FeeCandidate) {
    this.excluded.update(list => list.filter(x => x.id !== s.id));
    this.refreshPreview();
  }

  private selection() {
    return {
      targets: [...this.selected().values()],
      include_student_ids: this.included().map(s => s.id),
      exclude_student_ids: this.excluded().map(s => s.id),
    };
  }

  private refreshPreview() {
    clearTimeout(this.previewTimer);
    this.previewTimer = setTimeout(() => {
      const body = this.selection();
      if (!body.targets.length && !body.include_student_ids.length) { this.preview.set([]); return; }
      this.feesApi.preview(body).subscribe({
        next: list => this.preview.set(list),
        error: e => this.createError.set(e.error?.error || 'טעינת רשימת התלמידות נכשלה'),
      });
    }, 200);
  }

  create() {
    const title = this.title.trim();
    if (!title) { this.createError.set('נא להזין שם לתשלום'); return; }
    if (!(this.amountValue() > 0)) { this.createError.set('נא להזין סכום חיובי'); return; }
    if (!this.preview().length) { this.createError.set('לא נבחרו תלמידות'); return; }
    this.saving.set(true);
    this.createError.set('');
    this.feesApi.create({ title, amount: this.amountValue(), description: this.description.trim(), ...this.selection() }).subscribe({
      next: res => { this.saving.set(false); this.router.navigate(['/fees', res.id]); },
      error: e => { this.saving.set(false); this.createError.set(e.error?.error || 'יצירת התשלום נכשלה'); },
    });
  }
}
