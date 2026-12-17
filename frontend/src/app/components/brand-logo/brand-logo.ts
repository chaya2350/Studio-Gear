import { Component, HostListener, Input, signal } from '@angular/core';

let nextId = 0;

/**
 * הלוגו של "סמינר בClick": הסמל (D עם סמן עכבר) והשם, עם הנפשת כניסה קצרה.
 * הצבעים נלקחים ממשתני הצבע של המערכת, כך שהלוגו משתלב בערכת הנושא הקיימת ובמצב כהה.
 * מי שביקשה להפחית תנועה בהגדרות המערכת תראה את הלוגו בלי הנפשה.
 */
@Component({
  selector: 'app-brand-logo',
  template: `
    <span class="brand-logo" [class.icon-only]="iconOnly" [class.on-dark]="onDark" [class.play]="playing()"
      [style.--brand-logo-size.px]="size" role="img" aria-label="סמינר בClick">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <linearGradient [attr.id]="gradId" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" class="stop-a" />
            <stop offset="1" class="stop-b" />
          </linearGradient>
          <mask [attr.id]="maskId">
            <rect width="100" height="100" fill="#fff" />
            <path d="M46 44 L97 64 L74 72 L65 97 Z" fill="#000" stroke="#000" stroke-width="12" stroke-linejoin="round" />
          </mask>
        </defs>
        <path class="mark" fill-rule="evenodd" [attr.fill]="'url(#' + gradId + ')'" [attr.mask]="'url(#' + maskId + ')'"
          d="M14 6 H56 A38 38 0 0 1 94 44 V56 A38 38 0 0 1 56 94 H44 A38 38 0 0 1 6 56 V14 A8 8 0 0 1 14 6 Z M30 28 H55 A17 17 0 0 1 72 45 V55 A17 17 0 0 1 55 72 H45 A17 17 0 0 1 28 55 V30 Z" />
        <circle class="ripple" cx="46" cy="44" r="6" />
        <path class="cursor" d="M46 44 L97 64 L74 72 L65 97 Z" />
      </svg>
      @if (!iconOnly) {
        <span class="wordmark" aria-hidden="true">
          <span class="wm-top">סמינר</span>
          <span class="wm-bottom">ב<span class="wm-click">Click</span></span>
        </span>
      }
    </span>
  `,
  styles: [`
    :host { display: inline-flex; }
    .brand-logo {
      --brand-logo-size: 40px;
      --brand-a: var(--brand-logo-a, var(--primary, #0d9488));
      --brand-b: var(--brand-logo-b, #0891b2);
      --brand-ink: var(--brand-logo-ink, var(--text, #1e293b));
      display: inline-flex;
      align-items: center;
      gap: calc(var(--brand-logo-size) * 0.24);
      direction: rtl;
      line-height: 1;
      user-select: none;
    }
    .brand-logo.on-dark { --brand-a: #fff; --brand-b: #ccfbf1; --brand-ink: #fff; }
    svg { width: var(--brand-logo-size); height: var(--brand-logo-size); overflow: visible; flex-shrink: 0; }
    .stop-a { stop-color: var(--brand-a); }
    .stop-b { stop-color: var(--brand-b); }
    .cursor { fill: var(--brand-ink); stroke: var(--brand-ink); stroke-width: 3; stroke-linejoin: round; }
    .on-dark .cursor { fill: #0f172a; stroke: #0f172a; }
    .ripple { fill: none; stroke: var(--brand-b); stroke-width: 3; opacity: 0; }
    .on-dark .ripple { stroke: #fff; }

    .wordmark { display: inline-flex; flex-direction: column; gap: calc(var(--brand-logo-size) * 0.04); font-family: 'Heebo', sans-serif; color: var(--brand-ink); }
    .wm-top { font-weight: 900; font-size: calc(var(--brand-logo-size) * 0.52); letter-spacing: -0.5px; }
    .wm-bottom { font-weight: 800; font-size: calc(var(--brand-logo-size) * 0.47); }
    .wm-click {
      font-family: 'Fredoka', 'Heebo', sans-serif;
      font-weight: 700;
      display: inline-block;
      background: linear-gradient(90deg, var(--brand-b), var(--brand-a));
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }

    /* ── הנפשה ── */
    .play .mark { transform-box: fill-box; transform-origin: center; animation: brand-pop .7s cubic-bezier(.2,.9,.3,1.3) both; }
    .play .cursor { transform-box: fill-box; transform-origin: 0 0; animation: brand-fly .6s .45s cubic-bezier(.2,.8,.2,1) both, brand-tap 4s 1.1s ease-in-out infinite; }
    .play .ripple { transform-box: fill-box; transform-origin: center; animation: brand-ripple 4s 1.15s ease-out infinite; }
    .play .wm-top { animation: brand-slide .55s .25s ease-out both; }
    .play .wm-bottom { animation: brand-slide .55s .4s ease-out both; }
    .play .wm-click { animation: brand-glow 4s 1.2s ease-out infinite; }

    @keyframes brand-pop { from { transform: scale(.4) rotate(-25deg); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes brand-fly { from { transform: translate(60%, 60%) scale(.6); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes brand-tap { 0%, 100% { transform: none; } 5% { transform: scale(.82); } 10% { transform: none; } }
    @keyframes brand-ripple { 0% { opacity: .9; transform: scale(.5); } 10%, 100% { opacity: 0; transform: scale(4); } }
    @keyframes brand-slide { from { transform: translateX(-14px); opacity: 0; } to { transform: none; opacity: 1; } }
    @keyframes brand-glow { 0%, 100% { filter: none; } 10% { filter: brightness(1.4); } 20% { filter: none; } }

    .brand-logo.play { animation: brand-float 5s ease-in-out 1.6s infinite; }
    @keyframes brand-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-3px); } }

    @media (prefers-reduced-motion: reduce) {
      .brand-logo * { animation: none !important; }
      .brand-logo.play { animation: none !important; }
    }
  `],
})
export class BrandLogoComponent {
  /** גובה הסמל בפיקסלים; השם מותאם אליו. */
  @Input() size = 40;
  /** הצגת הסמל בלבד, בלי השם. */
  @Input() iconOnly = false;
  /** גרסה לבנה לרקע כהה או צבעוני. */
  @Input() onDark = false;
  /** הפעלת הנפשת הכניסה. */
  @Input() set animate(value: boolean) { this.playing.set(value); }

  protected readonly playing = signal(true);
  private readonly uid = ++nextId;
  protected readonly gradId = `brand-logo-grad-${this.uid}`;
  protected readonly maskId = `brand-logo-mask-${this.uid}`;

  /** ריחוף על הלוגו מפעיל שוב את ההנפשה. */
  @HostListener('mouseenter')
  replay() {
    if (!this.playing()) return;
    this.playing.set(false);
    requestAnimationFrame(() => this.playing.set(true));
  }
}
