import { Component, Input, ViewEncapsulation } from '@angular/core';
import { CommonModule } from '@angular/common';
import { approvalBackgroundUrl, approvalSigners } from './approval-print-assets';

// תצוגה מקדימה של האישור כפי שיודפס: הרקע, הנוסח והחתימות של סוג האישור
@Component({
  selector: 'app-approval-doc-preview',
  imports: [CommonModule],
  // הנוסח מגיע כ-HTML, ולכן העיצוב לא מוגבל לרכיב (כל המחלקות מתחילות ב-ad-)
  encapsulation: ViewEncapsulation.None,
  template: `
<div class="ad-page">
  <img [src]="backgroundUrl()" class="ad-bg" alt="">
  <div class="ad-content">
    <div class="ad-top">
      <div class="ad-bsd">בס"ד</div>
      <div>{{ today }}</div>
    </div>
    <div class="ad-title">{{ title }}</div>
    <div class="ad-body" [innerHTML]="bodyHtml"></div>
    <div class="ad-footer">
      <div *ngFor="let signer of signers()" class="ad-sig">
        <img *ngIf="signer.image_url" [src]="signer.image_url" alt="">
        <div *ngIf="!signer.image_url" class="ad-sig-missing" title="לחותמת הזו לא הועלתה תמונה. מעלים אותה בניהול ← סוגי אישורים">חסרה תמונת חתימה</div>
        <div class="ad-sig-name">{{ signer.title }}</div>
      </div>
    </div>
  </div>
</div>
`,
  styles: [`
.ad-page {
  position: relative; isolation: isolate; aspect-ratio: 148 / 210; width: 100%; max-width: 340px;
  background: white; border: 1px solid var(--border); border-radius: 6px; overflow: hidden;
  box-shadow: var(--shadow-sm); color: #1a1a1a;
}
.ad-bg { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; z-index: -1; }
.ad-content { display: flex; flex-direction: column; height: 100%; padding: 7% 8%; }
.ad-top { display: flex; flex-direction: column; gap: 2px; font-size: 0.62rem; color: #555; margin-bottom: 6%; }
.ad-bsd { font-weight: 700; color: #333; }
.ad-title { font-size: 0.95rem; font-weight: 900; text-align: center; margin-bottom: 4%; }
.ad-body { font-size: 0.66rem; line-height: 1.55; text-align: right; overflow: hidden; }
.ad-body p { margin: 0 0 2px; }
.ad-body p.ap-spacer { height: 4px; margin: 0; }
.ad-footer { margin-top: auto; display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: flex-end; gap: 8px 14px; padding-left: 18%; }
.ad-sig { display: flex; flex-direction: column; align-items: center; }
.ad-sig img { height: 30px; width: auto; max-width: 80px; object-fit: contain; }
.ad-sig-missing { height: 30px; display: flex; align-items: center; padding: 0 6px; font-size: 0.55rem; color: #b45309; border: 1px dashed #f59e0b; border-radius: 4px; background: #fffbeb; }
.ad-sig-name { font-size: 0.55rem; color: #444; margin-top: 2px; }
`]
})
export class ApprovalDocPreviewComponent {
  @Input() type: any = null;
  @Input() title = '';
  @Input() bodyHtml = '';
  readonly today = new Date().toLocaleDateString('he-IL');

  signers() { return approvalSigners(this.type); }
  backgroundUrl() { return approvalBackgroundUrl(this.type); }
}
