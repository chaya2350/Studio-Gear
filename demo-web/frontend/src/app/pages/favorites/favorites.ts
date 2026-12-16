import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { catchError, forkJoin, Observable, of } from 'rxjs';
import { Equipment, Student } from '../../models';
import { ApiService } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { Favorite, WorkspaceService } from '../../services/workspace.service';

@Component({
  selector: 'app-favorites',
  imports: [CommonModule, RouterLink],
  template: `<div class="page-header"><div><h1>מועדפים</h1><p class="subtitle">גישה מהירה לתלמידות ולפריטים שסימנת בכוכב</p></div></div>
  <p *ngIf="loading()" role="status" aria-label="טעינת המועדפים">
    <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
  </p>
  <p *ngIf="error()" class="alert alert-error" role="alert">{{ error() }}</p>

  <ng-container *ngIf="!loading()">
    <section *ngIf="studentFavorites().length" class="favorites-section">
      <h2>תלמידות <span class="count">{{ studentFavorites().length }}</span></h2>
      <div class="favorites-grid">
        <article class="card favorite-card" *ngFor="let item of studentFavorites()">
          <a *ngIf="studentById(item.item_id) as student; else missingStudent" [routerLink]="['/students', student.id_number]">
            <strong>{{ student.name }}</strong><small>{{ student.id_number }} · {{ student.track || 'ללא מסלול' }}</small>
          </a>
          <ng-template #missingStudent>
            <div class="missing"><strong>ת.ז. {{ item.item_id }}</strong><small>התלמידה לא נמצאה או שאין לך גישה אליה</small></div>
          </ng-template>
          <button *ngIf="canRemove()" type="button" (click)="remove(item)" aria-label="הסרה מהמועדפים">הסרה</button>
        </article>
      </div>
    </section>

    <section *ngIf="equipmentFavorites().length" class="favorites-section">
      <h2>ציוד <span class="count">{{ equipmentFavorites().length }}</span></h2>
      <div class="favorites-grid">
        <article class="card favorite-card" *ngFor="let item of equipmentFavorites()">
          <a *ngIf="equipmentById(item.item_id) as equipment; else missingEquipment" [routerLink]="['/equipment', equipment.id]">
            <strong>{{ equipment.name }}</strong><small>{{ equipment.category }} · {{ equipment.barcode }}</small>
          </a>
          <ng-template #missingEquipment>
            <div class="missing"><strong>פריט #{{ item.item_id }}</strong><small>הפריט נמחק מהמערכת</small></div>
          </ng-template>
          <button *ngIf="canRemove()" type="button" (click)="remove(item)" aria-label="הסרה מהמועדפים">הסרה</button>
        </article>
      </div>
    </section>

    <div *ngIf="!error() && !studentFavorites().length && !equipmentFavorites().length" class="empty">
      <p><strong>עדיין לא סימנת מועדפים</strong></p>
      <p>לחצי על הכוכב <span aria-hidden="true">☆</span> ליד השם בדף של תלמידה או של פריט ציוד, והוא יופיע כאן.</p>
    </div>
  </ng-container>`,
  styles: [`
    .favorites-section { margin-bottom: 24px; }
    .favorites-section h2 { font-size: 1rem; margin: 0 0 10px; display: flex; align-items: center; gap: 8px; }
    .count { font-size: .75rem; background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; padding: 1px 8px; color: var(--text-muted); }
    .favorites-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; }
    .favorite-card { padding: 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
    .favorite-card a, .missing { display: flex; flex-direction: column; gap: 4px; text-decoration: none; color: var(--text); min-width: 0; }
    .missing { opacity: .7; }
    .favorite-card small, .empty { color: var(--text-muted); }
    .favorite-card button { border: 1px solid var(--border); background: var(--surface-2); border-radius: 16px; padding: 6px 10px; cursor: pointer; color: var(--text-muted); flex-shrink: 0; }
    .empty { text-align: center; padding: 40px; }
    .empty p { margin: 4px 0; }
  `]
})
export class FavoritesComponent implements OnInit {
  readonly loading = signal(true);
  readonly error = signal('');
  private readonly students = signal<Student[]>([]);
  private readonly equipment = signal<Equipment[]>([]);

  /** מבוסס על המצב המשותף, כך שהסרה בכוכב בדף אחר מתעדכנת גם כאן */
  readonly studentFavorites = computed(() => this.workspace.favorites().filter(f => f.item_type === 'student'));
  readonly equipmentFavorites = computed(() => this.workspace.favorites().filter(f => f.item_type === 'equipment'));

  constructor(private workspace: WorkspaceService, private api: ApiService, private auth: AuthService) { }

  ngOnInit() {
    // תמיד טוענים מחדש בכניסה למסך, כדי להציג את המצב העדכני מהשרת
    this.workspace.loadFavorites().subscribe({
      next: items => this.loadDetails(items),
      error: () => { this.loading.set(false); this.error.set('לא ניתן לטעון מועדפים כרגע'); }
    });
  }

  /** טוען רק את הרשימות שבאמת נחוצות. כשל ברשימה אחת לא מפיל את המסך */
  private loadDetails(items: Favorite[]) {
    const needs = (type: Favorite['item_type']) => items.some(item => item.item_type === type);
    const safe = <T>(request: Observable<T[]>) => request.pipe(catchError(() => of([] as T[])));
    forkJoin({
      students: needs('student') ? safe(this.api.getStudents(undefined, true)) : of([] as Student[]),
      equipment: needs('equipment') ? safe(this.api.getEquipment(true)) : of([] as Equipment[])
    }).subscribe(({ students, equipment }) => {
      this.students.set(students);
      this.equipment.set(equipment);
      this.loading.set(false);
    });
  }

  canRemove(): boolean { return this.auth.hasPermission('favorites', 'delete'); }
  equipmentById(id: string) { return this.equipment().find(item => String(item.id) === id); }
  studentById(id: string) { return this.students().find(item => item.id_number === id); }

  remove(item: Favorite) {
    this.error.set('');
    this.workspace.toggleFavorite(item.item_type, item.item_id).subscribe({
      error: () => this.error.set('לא ניתן להסיר את המועדף כרגע')
    });
  }
}
