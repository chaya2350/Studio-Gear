import { Component, EventEmitter, Input, Output } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-specialization-picker',
  imports: [CommonModule],
  template: `
    <div class="spec-picker" role="group" aria-label="התמחויות">
      <button *ngFor="let option of options" type="button" class="spec-chip"
              [class.on]="isSelected(option)" [attr.aria-pressed]="isSelected(option)"
              (click)="toggle(option)">{{ option }}</button>
      <button *ngFor="let option of unlisted()" type="button" class="spec-chip on unlisted"
              title="לא ברשימה הקיימת — לחיצה להסרה" (click)="toggle(option)">{{ option }} ✕</button>
      <span *ngIf="!options.length" class="spec-empty">טוען רשימת התמחויות...</span>
    </div>
  `,
  styles: [`
    .spec-picker { display: flex; flex-wrap: wrap; gap: 6px; }
    .spec-chip {
      padding: 4px 11px; border: 1.5px solid var(--border); border-radius: 999px; cursor: pointer;
      background: var(--surface); color: var(--text); font: inherit; font-size: 0.82rem;
    }
    .spec-chip:hover { border-color: var(--primary); }
    .spec-chip.on { background: var(--primary); border-color: var(--primary); color: #fff; font-weight: 700; }
    .spec-chip.unlisted { background: #b42318; border-color: #b42318; }
    .spec-empty { color: var(--text-muted); font-size: 0.82rem; }
  `]
})
export class SpecializationPickerComponent {
  @Input() options: string[] = [];
  @Input() value = '';
  @Output() valueChange = new EventEmitter<string>();

  private tokens(): string[] {
    return [...new Set(String(this.value || '').split(/[;,،]/).map(item => item.trim()).filter(Boolean))];
  }

  isSelected(option: string) {
    return this.tokens().includes(option);
  }

  unlisted() {
    return this.tokens().filter(token => !this.options.includes(token));
  }

  toggle(option: string) {
    const current = new Set(this.tokens());
    if (current.has(option)) current.delete(option); else current.add(option);
    const ordered = [
      ...this.options.filter(item => current.has(item)),
      ...[...current].filter(item => !this.options.includes(item))
    ];
    this.value = ordered.join(', ');
    this.valueChange.emit(this.value);
  }
}
