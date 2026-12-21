import { NgIf } from '@angular/common';
import { Component, Input, OnChanges, computed, signal } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { Favorite, WorkspaceService } from '../../services/workspace.service';

/**
 * כוכב להוספה/הסרה של פריט או תלמידה ממסך "מועדפים".
 * מוצג רק למי שיש לה הרשאת שינוי במועדפים.
 */
@Component({
  selector: 'app-favorite-button',
  template: `
    <button *ngIf="canChange()" type="button" class="favorite-btn no-print"
      [class.is-favorite]="isFavorite()"
      [disabled]="busy()"
      [attr.aria-pressed]="isFavorite()"
      [attr.aria-label]="isFavorite() ? 'הסרה מהמועדפים' : 'הוספה למועדפים'"
      [title]="error() || (isFavorite() ? 'הסרה מהמועדפים' : 'הוספה למועדפים')"
      (click)="toggle()">
      <svg viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.8" stroke-linejoin="round">
        <path d="M12 2.8l2.84 5.75 6.35.93-4.6 4.48 1.09 6.32L12 17.3l-5.68 2.98 1.09-6.32-4.6-4.48 6.35-.93z"/>
      </svg>
    </button>
    <span *ngIf="error()" class="favorite-error" role="alert">{{ error() }}</span>
  `,
  imports: [NgIf],
  styles: [`
    :host { display: inline-flex; align-items: center; gap: 6px; vertical-align: middle; }
    .favorite-btn {
      display: inline-flex; align-items: center; justify-content: center;
      width: 34px; height: 34px; padding: 0; border-radius: 50%;
      border: 1px solid var(--border); background: var(--surface-2); color: var(--text-muted);
      cursor: pointer; transition: color .15s, background .15s, transform .15s;
    }
    .favorite-btn svg { width: 18px; height: 18px; fill: none; stroke: currentColor; }
    .favorite-btn:hover:not(:disabled) { color: #d97706; transform: scale(1.08); }
    .favorite-btn.is-favorite { color: #d97706; background: #fef3c7; border-color: #fcd34d; }
    .favorite-btn.is-favorite svg { fill: currentColor; }
    .favorite-btn:disabled { opacity: .6; cursor: wait; }
    .favorite-btn:focus-visible { outline: 2px solid var(--primary, #0d9488); outline-offset: 2px; }
    .favorite-error { font-size: .78rem; color: var(--danger, #dc2626); }
  `]
})
export class FavoriteButtonComponent implements OnChanges {
  @Input({ required: true }) type!: Favorite['item_type'];
  @Input({ required: true }) itemId!: string | number;

  readonly busy = signal(false);
  readonly error = signal('');
  private readonly key = signal<{ type: Favorite['item_type']; id: string } | null>(null);

  readonly isFavorite = computed(() => {
    const key = this.key();
    return !!key && this.workspace.favorites().some(f => f.item_type === key.type && f.item_id === key.id);
  });

  constructor(private workspace: WorkspaceService, private auth: AuthService) {}

  canChange(): boolean {
    return this.auth.hasPermission('favorites', 'create') || this.auth.hasPermission('favorites', 'delete');
  }

  ngOnChanges() {
    this.key.set(this.itemId == null || this.itemId === '' ? null : { type: this.type, id: String(this.itemId) });
    this.error.set('');
    if (this.canChange()) {
      this.workspace.ensureFavoritesLoaded().subscribe({ error: () => this.error.set('לא ניתן לטעון מועדפים') });
    }
  }

  toggle() {
    const key = this.key();
    if (!key || this.busy()) return;
    const removing = this.isFavorite();
    const action = removing ? 'delete' : 'create';
    if (!this.auth.hasPermission('favorites', action)) {
      this.error.set(removing ? 'אין לך הרשאה להסיר מועדפים' : 'אין לך הרשאה להוסיף מועדפים');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.workspace.toggleFavorite(key.type, key.id).subscribe({
      next: () => this.busy.set(false),
      error: () => {
        this.busy.set(false);
        this.error.set(removing ? 'ההסרה נכשלה' : 'ההוספה נכשלה');
      }
    });
  }
}
