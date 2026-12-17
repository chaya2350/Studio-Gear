import { Component, HostListener, Input, signal } from '@angular/core';

/**
 * הלוגו של "סמינר בClick" מקבצי המותג הרשמיים (brand kit).
 * לוגו מלא כשהגובה לפחות 32 פיקסלים, וסמל לבד בתפריט מצומצם.
 * הכניסה מונפשת בקצרה, ומי שביקשה הפחתת תנועה בהגדרות המערכת תראה את הלוגו בלי הנפשה.
 */
@Component({
  selector: 'app-brand-logo',
  template: `
    <span class="brand-logo" [class.play]="playing()" role="img" aria-label="סמינר בClick">
      @if (iconOnly) {
        <img [src]="onDark ? '/brand/symbol-one-color-white.svg' : '/brand/symbol-light-background.svg'" alt=""
          [style.height.px]="size" />
      } @else {
        <img [src]="onDark ? '/brand/logo-dark-background.svg' : '/brand/logo-light-background.svg'" alt=""
          [style.height.px]="size" />
      }
    </span>
  `,
  styles: [`
    :host { display: inline-flex; }
    .brand-logo { display: inline-flex; direction: rtl; line-height: 0; user-select: none; }
    img { width: auto; display: block; }
    .play { animation: brand-float 5s ease-in-out 1s infinite; }
    .play img { animation: brand-in .6s cubic-bezier(.2,.8,.2,1) both; }
    @keyframes brand-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }
    @keyframes brand-in { from { opacity: 0; transform: translateY(6px) scale(.97); } to { opacity: 1; transform: none; } }
    @media (prefers-reduced-motion: reduce) {
      .brand-logo, .brand-logo img { animation: none !important; }
    }
  `],
})
export class BrandLogoComponent {
  /** גובה בפיקסלים. ללוגו המלא לפחות 32. */
  @Input() size = 40;
  /** הצגת הסמל בלבד, בלי השם. */
  @Input() iconOnly = false;
  /** גרסה לרקע כהה או צבעוני. */
  @Input() onDark = false;
  /** הפעלת הנפשת הכניסה. */
  @Input() set animate(value: boolean) { this.playing.set(value); }

  protected readonly playing = signal(true);

  /** ריחוף על הלוגו מפעיל שוב את ההנפשה. */
  @HostListener('mouseenter')
  replay() {
    if (!this.playing()) return;
    this.playing.set(false);
    requestAnimationFrame(() => this.playing.set(true));
  }
}
