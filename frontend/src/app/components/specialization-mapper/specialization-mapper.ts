import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { UnknownSpecializationItem } from '../../services/api.service';

const NONE = '__none__';
const KEEP = '__keep__';

@Component({
  selector: 'app-specialization-mapper',
  imports: [CommonModule, FormsModule],
  template: `
    <div class="mapper-backdrop" (click)="cancel.emit()">
      <section class="mapper-card" role="dialog" aria-modal="true" aria-labelledby="mapper-title"
               (click)="$event.stopPropagation()">
        <h2 id="mapper-title" class="mapper-title">{{ title }}</h2>
        <p class="mapper-hint">
          ההתמחויות הבאות לא קיימות ברשימת המסלולים. לכל אחת יש לבחור לאיזה מסלול היא שייכת.
          הבחירה נשמרת, ובפעם הבאה הערך יזוהה אוטומטית.
        </p>

        <div class="mapper-list">
          <div *ngFor="let item of items" class="mapper-row">
            <div class="mapper-info">
              <strong class="mapper-value">{{ item.value }}</strong>
              <span class="mapper-meta">
                {{ item.count }} {{ item.count === 1 ? 'מורה' : 'מורות' }}:
                {{ item.teachers.join(', ') }}<span *ngIf="item.count > item.teachers.length">…</span>
              </span>
            </div>
            <select [ngModel]="choices[item.value]" (ngModelChange)="choices[item.value] = $event"
                    [attr.aria-label]="'המסלול של ' + item.value">
              <option value="">בחרי מסלול...</option>
              <option *ngFor="let option of options" [value]="option">{{ option }}</option>
              <option [value]="none">ללא התמחות</option>
              <option *ngIf="allowKeep" [value]="keep">השאר כפי שהוא</option>
            </select>
          </div>
        </div>

        <div class="mapper-actions">
          <button class="btn btn-primary" type="button" [disabled]="busy || !allChosen()" (click)="confirmChoices()">
            {{ busy ? 'שומר...' : confirmLabel }}
          </button>
          <button class="btn btn-secondary" type="button" [disabled]="busy" (click)="cancel.emit()">ביטול</button>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .mapper-backdrop { position: fixed; inset: 0; z-index: 950; background: rgba(15, 23, 42, .55);
      display: flex; align-items: center; justify-content: center; padding: 16px; }
    .mapper-card { background: var(--surface); border-radius: var(--radius); padding: 24px; width: min(640px, 100%);
      max-height: 90vh; display: flex; flex-direction: column; gap: 12px; box-shadow: 0 16px 40px rgba(0,0,0,.25); }
    .mapper-title { margin: 0; font-size: 1.1rem; font-weight: 800; color: var(--primary); }
    .mapper-hint { margin: 0; color: var(--text-muted); font-size: 0.88rem; line-height: 1.5; }
    .mapper-list { overflow-y: auto; display: flex; flex-direction: column; gap: 10px; padding: 2px; }
    .mapper-row { display: grid; grid-template-columns: 1fr minmax(160px, 220px); gap: 12px; align-items: center;
      padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); }
    .mapper-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .mapper-value { font-size: 1rem; }
    .mapper-meta { color: var(--text-muted); font-size: 0.78rem; overflow-wrap: anywhere; }
    .mapper-row select { width: 100%; padding: 8px 10px; border: 1.5px solid var(--border); border-radius: var(--radius-sm);
      font: inherit; background: var(--surface); color: var(--text); }
    .mapper-actions { display: flex; gap: 8px; }
    @media (max-width: 560px) { .mapper-row { grid-template-columns: 1fr; } }
  `]
})
export class SpecializationMapperComponent implements OnChanges {
  @Input() items: UnknownSpecializationItem[] = [];
  @Input() options: string[] = [];
  @Input() title = 'התמחויות שלא זוהו';
  @Input() confirmLabel = 'אישור';
  @Input() allowKeep = false;
  @Input() busy = false;
  @Output() confirm = new EventEmitter<Record<string, string>>();
  @Output() cancel = new EventEmitter<void>();

  readonly none = NONE;
  readonly keep = KEEP;
  choices: Record<string, string> = {};

  ngOnChanges() {
    const next: Record<string, string> = {};
    for (const item of this.items) {
      const suggestion = item.suggestion && this.options.includes(item.suggestion) ? item.suggestion : '';
      next[item.value] = this.choices[item.value] || suggestion;
    }
    this.choices = next;
  }

  allChosen() {
    return this.items.every(item => !!this.choices[item.value]);
  }

  confirmChoices() {
    const mappings: Record<string, string> = {};
    for (const item of this.items) {
      const choice = this.choices[item.value];
      if (!choice || choice === KEEP) continue;
      mappings[item.value] = choice === NONE ? '' : choice;
    }
    this.confirm.emit(mappings);
  }
}
