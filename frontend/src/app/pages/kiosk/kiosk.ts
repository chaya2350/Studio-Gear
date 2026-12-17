import { Component, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { ApiService, SavedPaymentCard } from '../../services/api.service';
import { AuthService } from '../../services/auth.service';
import { PaymentCardDialogComponent } from '../../components/payment-card-dialog/payment-card-dialog';
import { loanMayCharge } from '../../utils/payment-message';

type KioskStep = 'id' | 'student' | 'select-equipment' | 'confirm' | 'success' | 'approval' | 'approval-success' | 'exam' | 'fees' | 'done';

interface KioskOpenExam { id: number; name: string; subject?: string | null; exam_date?: string | null; start_time?: string | null; }
interface KioskCharge { charge_id: number; title: string; balance: number; }

interface KioskEquipment {
  id: number;
  name: string;
  category: string;
  subcategory?: string;
  barcode: string;
  is_loaned: number;
  is_reserved: number;
  overdue_price_per_day?: number | null;
}

/** תאריך בפורמט YYYY-MM-DD לפי השעון המקומי. toISOString מחזיר UTC, ובישראל הוא מזיז את התאריך יום אחורה. */
function localDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

@Component({
  selector: 'app-kiosk',
  imports: [CommonModule, FormsModule, PaymentCardDialogComponent],
  template: `
    <div class="kiosk" (click)="resetIdleTimer()">

      <!-- Top bar -->
      <header class="kiosk-header">
        <div class="kiosk-brand">
          <img src="/logo.png" alt="לוגו" class="kiosk-logo">
          <span>קיוסק השאלה עצמאית</span>
        </div>
        <button class="exit-btn" (click)="exitKiosk()" title="יציאה">יציאה</button>
      </header>

      <!-- Greeting — changes with time of day -->
      @if (!isIdle()) {
        <p class="kiosk-greeting" role="status">{{ greeting() }}</p>
      }

      <!-- Idle overlay -->
      @if (isIdle()) {
        <div class="idle-overlay" (click)="resetIdleTimer()">
          <div class="idle-content">
            <div class="idle-pulse"></div>
            <p class="idle-title">לחצי להתחלה</p>
            <p class="idle-sub">קיוסק השאלת ציוד עצמאית</p>
          </div>
        </div>
      }

      <!-- Step: Enter ID -->
      @if (!isIdle() && step() === 'id') {
        <div class="step-container">
          <div class="step-card">
            <span class="step-icon"></span>
            <h2 class="step-title">הכניסי את תעודת הזהות שלך</h2>
            <p class="step-sub">הקלידי תעודת זהות או סרקי ברקוד תלמידה, ואז לחצי על "המשך"</p>
            <input
              class="kiosk-input"
              type="text"
              inputmode="numeric"
              [(ngModel)]="idInput"
              (keyup.enter)="lookupStudent()"
              placeholder="000000000"
              maxlength="32"
              autofocus
            />
            @if (lookupError()) {
              <p class="step-error">{{ lookupError() }}</p>
            }
            <button class="kiosk-btn kiosk-btn--primary" [disabled]="idInput.length < 5" (click)="lookupStudent()">
              המשך ←
            </button>
          </div>
        </div>
      }

      <!-- Step: Confirm student identity -->
      @if (!isIdle() && step() === 'student') {
        <div class="step-container">
          <div class="step-card step-card--wide">
            <span class="step-icon"></span>
            <h2 class="step-title">שלום, {{ student()?.name }}</h2>
            <p class="step-sub">
              {{ student()?.track }}{{ student()?.year ? ' · ' + student()?.year : '' }}
            </p>
            @if ((student()?.loans || []).filter(l => !l.actual_return).length > 0) {
              <div class="active-loans-banner">
                <span></span>
                <span>יש לך {{ (student()?.loans || []).filter(l => !l.actual_return).length }} פריטי ציוד בחוץ</span>
              </div>
            }
            @for (a of approvedNotices(); track a.id) {
              <div class="approval-ready-banner" [class.issued]="a.status === 'issued'" role="status">
                <span class="approval-ready-icon">✓</span>
                <span>
                  <strong>האישור "{{ a.approval_type_kind === 'other' ? a.requested_type : a.approval_type_name }}" אושר!</strong>
                  {{ a.status === 'issued' ? 'הוא מוכן, ואפשר לאסוף אותו במזכירות.' : 'המזכירות מכינה אותו, ובקרוב יהיה אפשר לאסוף.' }}
                </span>
              </div>
            }
            <div class="my-approvals">
              <div class="my-approvals-title">האישורים שלי</div>
              @if (!canUseApprovals()) {
                <p class="my-approvals-empty">לחשבון הקיוסק אין הרשאה לאישורים. אפשר להפעיל אותה בניהול ← הרשאות ← "אישורים" (צפייה והוספה).</p>
              } @else if (myApprovals().length === 0) {
                <p class="my-approvals-empty">עדיין אין לך בקשות לאישורים</p>
              }
              @for (a of myApprovals(); track a.id) {
                <div class="my-approval-row">
                  <span class="my-approval-name">{{ a.approval_type_kind === 'other' ? 'אחר: ' + a.requested_type : a.approval_type_name }}</span>
                  <span class="my-approval-date">{{ a.created_at.slice(0, 10) }}</span>
                  <span class="my-approval-status" [class]="'st-' + a.status">{{ statusLabel(a.status) }}</span>
                </div>
              }
            </div>
            <div class="step-actions">
              <div class="action-grid">
                <button class="kiosk-btn kiosk-btn--primary" (click)="goToEquipment()">
                  השאלת ציוד ←
                </button>
                <button class="kiosk-btn kiosk-btn--alt" [disabled]="!canUseApprovals()" (click)="goToApproval()">
                  בקשת אישור
                </button>
                <button class="kiosk-btn kiosk-btn--alt" (click)="showExams()">
                  רישום להשלמת מבחן
                </button>
                <button class="kiosk-btn kiosk-btn--alt" (click)="openFees()">
                  תשלום חיובים
                </button>
                <button class="kiosk-btn kiosk-btn--ghost action-full" (click)="reset()">
                  חזרה
                </button>
              </div>
              @if (actionError()) {
                <p class="step-error">{{ actionError() }}</p>
              }
            </div>
          </div>
        </div>
      }

      <!-- Step: Approval request -->
      @if (!isIdle() && step() === 'approval') {
        <div class="step-container">
          <div class="step-card step-card--wide">
            <span class="step-icon"></span>
            <h2 class="step-title">בקשת אישור</h2>
            <p class="step-sub">{{ student()?.name }} · הבקשה תעבור למזכירות לטיפול</p>
            <div class="approval-form">
              <span class="approval-label" id="kiosk-approval-type">איזה אישור את צריכה?</span>
              <div class="approval-type-grid" role="radiogroup" aria-labelledby="kiosk-approval-type">
                @for (t of approvalTypes(); track t.id) {
                  <button type="button" role="radio" class="approval-type-option"
                          [class.selected]="approvalTypeId === t.id" [attr.aria-checked]="approvalTypeId === t.id"
                          (click)="approvalTypeId = t.id">{{ t.name }}</button>
                }
                <button type="button" role="radio" class="approval-type-option approval-type-option--other"
                        [class.selected]="approvalTypeId === OTHER_APPROVAL" [attr.aria-checked]="approvalTypeId === OTHER_APPROVAL"
                        (click)="approvalTypeId = OTHER_APPROVAL">אישור אחר…</button>
              </div>
              @if (approvalTypeId === OTHER_APPROVAL) {
                <label class="approval-label" for="kiosk-approval-other">פרטי בדיוק איזה אישור את צריכה</label>
                <textarea id="kiosk-approval-other" class="kiosk-input kiosk-input--sm approval-notes" [(ngModel)]="approvalOther"
                          maxlength="300" rows="3"
                          placeholder="לדוגמה: אישור שאני לומדת במגמה ומשתתפת בקורס עזרה ראשונה, לצורך הגשה למעסיק"></textarea>
              }
              <label class="approval-label" for="kiosk-approval-reason">למה צריך את האישור?</label>
              <input id="kiosk-approval-reason" class="kiosk-input kiosk-input--sm" [(ngModel)]="approvalReason"
                     maxlength="150" placeholder="לדוגמה: להגשה לביטוח לאומי">
              <label class="approval-label" for="kiosk-approval-notes">הערות <span class="optional">(לא חובה)</span></label>
              <textarea id="kiosk-approval-notes" class="kiosk-input kiosk-input--sm approval-notes" [(ngModel)]="approvalNotes"
                        maxlength="200" rows="3" placeholder="משהו שחשוב שהמזכירות תדע"></textarea>
            </div>
            @if (approvalError()) {
              <p class="step-error">{{ approvalError() }}</p>
            }
            <div class="step-actions">
              <button class="kiosk-btn kiosk-btn--primary" [disabled]="submitting()" (click)="submitApproval()">
                {{ submitting() ? 'שולחת...' : 'שליחת הבקשה' }}
              </button>
              <button class="kiosk-btn kiosk-btn--ghost" (click)="step.set('student')">
                חזרה
              </button>
            </div>
          </div>
        </div>
      }

      @if (!isIdle() && step() === 'approval-success') {
        <div class="step-container">
          <div class="step-card">
            <span class="step-icon"></span>
            <h2 class="step-title">הבקשה נשלחה!</h2>
            <p class="step-sub">המזכירות תטפל בבקשה, והאישור יחכה לך במזכירות כשיהיה מוכן.</p>
            <div class="step-actions">
              <button class="kiosk-btn kiosk-btn--primary" (click)="step.set('student')">
                לאישורים שלי
              </button>
              <button class="kiosk-btn kiosk-btn--ghost" (click)="reset()">
                סיום
              </button>
            </div>
          </div>
        </div>
      }

      <!-- Step: Select equipment -->
      @if (!isIdle() && step() === 'select-equipment') {
        <div class="step-container step-container--wide">
          <h2 class="equip-title">בחרי ציוד להשאלה</h2>
          <p class="equip-sub">לחצי על פריט כדי להוסיפו לסל</p>

          <!-- Availability date picker -->
          <div class="date-picker-row">
            <label class="date-picker-label">בדיקת זמינות לתאריך:</label>
            <input
              type="date"
              class="kiosk-input kiosk-input--sm"
              [min]="todayStr"
              [max]="maxDateStr"
              [ngModel]="availabilityDate()"
              (ngModelChange)="onAvailabilityChange($event)"
            />
            @if (availabilityDate() !== todayStr) {
              <span class="date-hint">מוצג מה פנוי בתאריך {{ availabilityDate() }}</span>
            }
          </div>

          <!-- Filter tabs -->
          <div class="filter-tabs">
            @for (cat of categories; track cat) {
              <button
                [class.active]="activeCategory() === cat"
                (click)="activeCategory.set(cat)">
                {{ cat }}
              </button>
            }
          </div>

          <!-- Equipment grid -->
          <div class="equip-grid">
            @for (eq of filteredEquipment(); track eq.id) {
              <div
                class="equip-card"
                [class.equip-card--selected]="isSelected(eq.id)"
                [class.equip-card--loaned]="eq.is_loaned"
                (click)="toggleItem(eq)">
                <div class="equip-card-top">
                  <span class="equip-cat">{{ eq.category }}</span>
                  @if (isSelected(eq.id)) {
                    <span class="equip-check">✓</span>
                  }
                  @if (eq.is_loaned) {
                    <span class="equip-busy">תפוס</span>
                  }
                </div>
                <p class="equip-name">{{ eq.name }}</p>
                <p class="equip-barcode">{{ eq.barcode }}</p>
              </div>
            }
          </div>

          <!-- Cart summary -->
          @if (cart().length > 0) {
            <div class="cart-bar">
              <span>{{ cart().length }} פריטים נבחרו</span>
              <button class="kiosk-btn kiosk-btn--primary" (click)="goToConfirm()">
                אישור והשאלה ←
              </button>
            </div>
          }
        </div>
      }

      <!-- Step: Confirm -->
      @if (!isIdle() && step() === 'confirm') {
        <div class="step-container">
          <div class="step-card step-card--wide">
            <span class="step-icon"></span>
            <h2 class="step-title">אישור השאלה</h2>
            <p class="step-sub">{{ student()?.name }} · {{ todayStr }}</p>

            <div class="confirm-list">
              @for (item of cart(); track item.id) {
                <div class="confirm-row">
                  <span class="confirm-name">{{ item.name }}</span>
                  <span class="confirm-cat">{{ item.category }}</span>
                </div>
              }
            </div>

            <div class="confirm-dates">
              <label>תאריך החזרה *
                @if (availabilityDate() > todayStr) {
                  <span>(ההשאלה מתחילה בתאריך {{ loanStartDate() }})</span>
                }
                <input type="date" [(ngModel)]="returnDate" [min]="loanStartDate()" [max]="loanMaxReturn()" class="kiosk-input kiosk-input--sm">
              </label>
            </div>

            @if (needsCard()) {
              <div class="confirm-dates">
                <p class="step-sub">לחלק מהציוד יש קנס איחור. יש לשמור כרטיס אשראי — הוא יחויב רק אם ההחזרה תתאחר.</p>
                @if (savedCard(); as card) {
                  <p class="step-sub">כרטיס ****{{ card.last4 }} נשמר ✓</p>
                } @else {
                  <button type="button" class="kiosk-btn kiosk-btn--ghost" (click)="showCardDialog.set(true)">שמירת כרטיס אשראי</button>
                }
              </div>
            }
            @if (showCardDialog()) {
              <app-payment-card-dialog (saved)="onCardSaved($event)" (cancelled)="showCardDialog.set(false)" />
            }

            @if (confirmError()) {
              <p class="step-error">{{ confirmError() }}</p>
            }

            <div class="step-actions">
              <button class="kiosk-btn kiosk-btn--primary" [disabled]="!returnDate || submitting()"
                      [attr.aria-label]="submitting() ? 'מעבדת את ההשאלה' : 'אישור סופי'" (click)="submitLoans()">
                <span *ngIf="submitting()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                <ng-container *ngIf="!submitting()">אישור סופי ←</ng-container>
              </button>
              <button class="kiosk-btn kiosk-btn--ghost" (click)="step.set('select-equipment')">
                חזרה
              </button>
            </div>
          </div>
        </div>
      }

      <!-- Step: Exam registration -->
      @if (!isIdle() && step() === 'exam') {
        <div class="step-container step-container--wide">
          <button class="back-arrow" (click)="reset()">→ חזרה לקיוסק</button>
          <h2 class="equip-title">רישום להשלמת מבחן</h2>
          <p class="equip-sub">בחרי מבחן פתוח להרשמה</p>
          <div class="action-list">
            @for (e of openExams(); track e.id) {
              <button class="action-item" [disabled]="submitting()" (click)="registerExam(e)">
                <span class="action-main">{{ e.name }}</span>
                <span class="action-sub">
                  {{ e.subject || '' }}{{ e.exam_date ? ' · ' + e.exam_date : '' }}{{ e.start_time ? ' · ' + e.start_time : '' }}
                </span>
              </button>
            } @empty {
              <p class="step-sub">אין מבחנים פתוחים להרשמה כרגע</p>
            }
          </div>
          @if (actionError()) {
            <p class="step-error">{{ actionError() }}</p>
          }
          <div class="step-actions">
            <button class="kiosk-btn kiosk-btn--ghost" (click)="backToStudent()">חזרה</button>
          </div>
        </div>
      }

      <!-- Step: Fee payment -->
      @if (!isIdle() && step() === 'fees') {
        <div class="step-container step-container--wide">
          <button class="back-arrow" (click)="reset()">→ חזרה לקיוסק</button>
          <h2 class="equip-title">תשלום חיובים</h2>
          @if (!paymentEnabled()) {
            <p class="step-error">סליקה אינה פעילה כרגע. ניתן לשלם במזכירות.</p>
          }
          <p class="equip-sub">לחצי על חיוב כדי לשלמו בכרטיס האשראי</p>
          <div class="action-list">
            @for (c of charges(); track c.charge_id) {
              <button class="action-item" [disabled]="!paymentEnabled() || paying()" (click)="payCharge(c)">
                <span class="action-main">{{ c.title }}</span>
                <span class="action-sub">לתשלום: {{ c.balance }} ₪</span>
              </button>
            } @empty {
              <p class="step-sub">אין חיובים פתוחים</p>
            }
          </div>
          @if (paying()) {
            <p class="step-sub">מעבדת את התשלום...</p>
          }
          @if (actionError()) {
            <p class="step-error">{{ actionError() }}</p>
          }
          @if (showCardDialog()) {
            <app-payment-card-dialog (saved)="onCardSaved($event)" (cancelled)="cancelCardDialog()" />
          }
          <div class="step-actions">
            <button class="kiosk-btn kiosk-btn--ghost" (click)="backToStudent()">חזרה</button>
          </div>
        </div>
      }

      <!-- Step: Generic done (approval / exam / payment) -->
      @if (!isIdle() && step() === 'done') {
        <div class="step-container">
          <div class="step-card">
            <div class="success-anim">
              <svg viewBox="0 0 80 80" fill="none">
                <circle cx="40" cy="40" r="36" stroke="#10b981" stroke-width="4" opacity="0.2"/>
                <circle cx="40" cy="40" r="36" stroke="#10b981" stroke-width="4"
                  stroke-dasharray="226" stroke-dashoffset="0" class="success-ring"/>
                <path d="M25 40l10 12 20-22" stroke="#10b981" stroke-width="4"
                  stroke-linecap="round" stroke-linejoin="round"
                  stroke-dasharray="50" stroke-dashoffset="0"
                  class="success-check"/>
              </svg>
            </div>
            <h2 class="step-title">{{ doneTitle() }}</h2>
            <p class="step-sub">{{ doneSub() }}</p>
            <button class="kiosk-btn kiosk-btn--primary" (click)="reset()">סיום</button>
          </div>
        </div>
      }

      <!-- Step: Success -->
      @if (!isIdle() && step() === 'success') {
        <div class="step-container">
          <div class="step-card">
            <div class="success-anim">
              <svg viewBox="0 0 80 80" fill="none">
                <circle cx="40" cy="40" r="36" stroke="#10b981" stroke-width="4" opacity="0.2"/>
                <circle cx="40" cy="40" r="36" stroke="#10b981" stroke-width="4"
                  stroke-dasharray="226" stroke-dashoffset="226"
                  class="success-ring"/>
                <path d="M25 40l10 12 20-22" stroke="#10b981" stroke-width="4"
                  stroke-linecap="round" stroke-linejoin="round"
                  stroke-dasharray="50" stroke-dashoffset="50"
                  class="success-check"/>
              </svg>
            </div>
            <h2 class="step-title">ההשאלה בוצעה בהצלחה!</h2>
            <p class="step-sub">שמרי על הציוד ותחזירי עד {{ returnDate }}</p>
            <div class="success-items">
              @for (item of cart(); track item.id) {
                <span class="success-chip">{{ item.name }}</span>
              }
            </div>
            <button class="kiosk-btn kiosk-btn--primary" (click)="reset()">
              סיום
            </button>
          </div>
        </div>
      }

    </div>
  `,
  styles: [`
    :host { display: block; }

    /* ── Shell ── */
    .kiosk {
      min-height: 100vh;
      background: linear-gradient(160deg, #0f1a2e 0%, #0d1421 50%, #061118 100%);
      display: flex;
      flex-direction: column;
      position: relative;
      overflow: hidden;
    }

    /* Ambient glow */
    .kiosk::before {
      content: '';
      position: fixed;
      top: -30%;
      right: 10%;
      width: 60vw;
      height: 60vw;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(13,148,136,0.08) 0%, transparent 70%);
      pointer-events: none;
    }

    /* ── Header ── */
    .kiosk-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 16px 32px;
      background: rgba(255,255,255,0.03);
      border-bottom: 1px solid rgba(255,255,255,0.06);
      backdrop-filter: blur(8px);
    }

    .kiosk-brand {
      display: flex;
      align-items: center;
      gap: 12px;
      color: rgba(255,255,255,0.7);
      font-size: 0.9rem;
      font-weight: 700;
    }

    /* greeting — breathes quietly under the kiosk header */
    .kiosk-greeting {
      margin: 18px 32px -6px;
      text-align: center;
      color: rgba(255,255,255,0.55);
      font-size: 1rem;
      font-weight: 600;
      letter-spacing: 0.4px;
      animation: greeting-in 0.8s ease both;
    }
    @keyframes greeting-in {
      from { opacity: 0; transform: translateY(-6px); }
      to   { opacity: 1; transform: translateY(0); }
    }

    .kiosk-logo {
      height: 36px;
      opacity: 0.8;
    }

    .exit-btn {
      background: rgba(255,255,255,0.06);
      border: 1px solid rgba(255,255,255,0.12);
      color: rgba(255,255,255,0.5);
      padding: 8px 16px;
      border-radius: 8px;
      cursor: pointer;
      font-size: 0.8rem;
      font-weight: 600;
      transition: all 0.18s;
      &:hover { background: rgba(255,0,0,0.15); border-color: rgba(255,0,0,0.3); color: #ff6b6b; }
    }

    /* ── Idle ── */
    .idle-overlay {
      position: fixed;
      inset: 0;
      z-index: 100;
      background: linear-gradient(160deg, #0f1a2e 0%, #061118 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }

    .idle-content {
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
    }

    .idle-pulse {
      width: 120px;
      height: 120px;
      border-radius: 50%;
      background: radial-gradient(circle, rgba(13,148,136,0.3) 0%, transparent 70%);
      animation: idle-pulse 2s ease-in-out infinite;
    }
    @keyframes idle-pulse {
      0%, 100% { transform: scale(1); opacity: 0.7; }
      50%       { transform: scale(1.15); opacity: 1; }
    }

    .idle-title {
      font-size: 2rem;
      font-weight: 900;
      color: white;
    }
    .idle-sub {
      font-size: 1rem;
      color: rgba(255,255,255,0.4);
    }

    /* ── Step containers ── */
    .step-container {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 40px 24px;
      animation: fade-up 0.35s cubic-bezier(0.34,1.2,0.64,1);
    }
    .step-container--wide {
      flex-direction: column;
      align-items: stretch;
      padding: 32px 40px;
    }

    @keyframes fade-up {
      from { opacity: 0; transform: translateY(20px); }
      to   { opacity: 1; transform: translateY(0); }
    }

    .step-card {
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 24px;
      padding: 40px 48px;
      max-width: 480px;
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 16px;
      backdrop-filter: blur(12px);
    }
    .step-card--wide { max-width: 640px; }

    .step-icon { font-size: 3rem; line-height: 1; }

    .step-title {
      font-size: 1.8rem;
      font-weight: 900;
      color: white;
      text-align: center;
      letter-spacing: -0.5px;
    }

    .step-sub {
      font-size: 0.9rem;
      color: rgba(255,255,255,0.45);
      text-align: center;
    }

    .step-error {
      font-size: 0.85rem;
      color: #ff6b6b;
      font-weight: 600;
      text-align: center;
    }

    .step-actions {
      display: flex;
      flex-direction: column;
      gap: 10px;
      width: 100%;
      margin-top: 8px;
    }

    /* ── Kiosk input ── */
    .kiosk-input {
      width: 100%;
      height: 60px;
      border-radius: 14px;
      border: 2px solid rgba(255,255,255,0.1);
      background: rgba(255,255,255,0.05);
      color: white;
      font-size: 1.6rem;
      font-weight: 700;
      text-align: center;
      letter-spacing: 4px;
      outline: none;
      font-family: monospace;
      transition: border-color 0.2s;
      padding: 0 16px;

      &:focus { border-color: #0d9488; box-shadow: 0 0 0 4px rgba(13,148,136,0.15); }
      &::placeholder { color: rgba(255,255,255,0.15); letter-spacing: 2px; font-size: 1.1rem; }
    }
    .kiosk-btn--approval { background: linear-gradient(135deg, #7c3aed, #4f46e5); }
    .approval-ready-banner {
      width: 100%; display: flex; align-items: center; gap: 12px; margin-bottom: 10px; padding: 12px 16px;
      text-align: right; border-radius: 14px; font-size: 1rem; color: #ecfdf5;
      background: rgba(16,185,129,0.18); border: 1.5px solid rgba(16,185,129,0.55);
      strong { display: block; font-size: 1.08rem; color: #6ee7b7; }
    }
    .approval-ready-banner:not(.issued) { background: rgba(59,130,246,0.16); border-color: rgba(59,130,246,0.5); strong { color: #93c5fd; } }
    .approval-ready-icon {
      flex-shrink: 0; width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
      background: #10b981; color: white; font-weight: 900; font-size: 1.1rem;
    }
    .approval-ready-banner:not(.issued) .approval-ready-icon { background: #3b82f6; }
    .my-approvals {
      width: 100%; margin: 4px 0 16px; padding: 12px 14px; text-align: right;
      background: rgba(255,255,255,0.05); border: 1px solid rgba(255,255,255,0.12); border-radius: 14px;
    }
    .my-approvals-title { font-weight: 800; color: #f1f5f9; margin-bottom: 8px; }
    .my-approvals-empty { margin: 0; color: #94a3b8; font-size: 0.9rem; }
    .my-approval-row {
      display: flex; align-items: center; gap: 10px; padding: 7px 0;
      border-top: 1px solid rgba(255,255,255,0.08); color: #e2e8f0; font-size: 0.92rem;
    }
    .my-approval-row:first-of-type { border-top: 0; }
    .my-approval-name { flex: 1; font-weight: 600; }
    .my-approval-date { color: #94a3b8; font-size: 0.8rem; direction: ltr; }
    .my-approval-status { padding: 3px 10px; border-radius: 20px; font-size: 0.78rem; font-weight: 700; }
    .st-pending { background: rgba(245,158,11,0.18); color: #fcd34d; }
    .st-approved { background: rgba(59,130,246,0.18); color: #93c5fd; }
    .st-issued { background: rgba(16,185,129,0.18); color: #6ee7b7; }
    .st-rejected { background: rgba(239,68,68,0.18); color: #fca5a5; }
    .approval-form { display: flex; flex-direction: column; gap: 8px; width: 100%; text-align: right; }
    .approval-label { font-weight: 700; font-size: 0.95rem; margin-top: 6px; }
    .approval-label .optional { font-weight: 400; opacity: 0.7; }
    .kiosk-input.approval-notes { resize: vertical; min-height: 80px; font-family: inherit; height: auto; padding: 10px 14px; text-align: right; }
    .approval-form .kiosk-input { font-family: inherit; }
    .approval-form .kiosk-input::placeholder { color: rgba(255,255,255,0.45); font-size: 0.95rem; letter-spacing: 0; }
    .approval-type-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; margin-top: 6px; }
    .approval-type-option {
      min-height: 52px; padding: 10px 12px; border-radius: 12px; cursor: pointer;
      border: 2px solid rgba(255,255,255,0.18); background: rgba(255,255,255,0.08);
      color: #f1f5f9; font: inherit; font-size: 1rem; font-weight: 700; text-align: center;
      transition: border-color 0.15s, background 0.15s;
    }
    .approval-type-option:hover { border-color: rgba(167,139,250,0.7); }
    .approval-type-option.selected { border-color: #a78bfa; background: rgba(124,58,237,0.35); color: #fff; }
    .approval-type-option--other { border-style: dashed; }
    .kiosk-btn--secondary {
      background: rgba(255,255,255,0.1);
      border: 1px solid rgba(255,255,255,0.3);
      color: #f1f5f9;
    }
    .kiosk-btn--secondary:hover { background: rgba(255,255,255,0.18); }
    .approval-label { color: #e2e8f0; }

    .kiosk-input--sm {
      height: 44px;
      font-size: 1rem;
      letter-spacing: 0;
      margin-top: 6px;
      display: block;
    }

    /* ── Kiosk buttons ── */
    .kiosk-btn {
      width: 100%;
      height: 56px;
      border-radius: 14px;
      font-size: 1.1rem;
      font-weight: 800;
      font-family: inherit;
      cursor: pointer;
      border: none;
      transition: all 0.18s;

      &--primary {
        background: linear-gradient(135deg, #0d9488 0%, #0891b2 100%);
        color: white;
        box-shadow: 0 6px 20px rgba(13,148,136,0.35);
        &:hover:not(:disabled) { transform: translateY(-2px); box-shadow: 0 10px 28px rgba(13,148,136,0.45); }
        &:disabled { opacity: 0.4; cursor: not-allowed; }
      }

      &--ghost {
        background: rgba(255,255,255,0.06);
        color: rgba(255,255,255,0.5);
        border: 1px solid rgba(255,255,255,0.1);
        &:hover { background: rgba(255,255,255,0.1); color: white; }
      }
    }

    /* ── Active loans banner ── */
    .active-loans-banner {
      background: rgba(245,158,11,0.12);
      border: 1px solid rgba(245,158,11,0.25);
      border-radius: 10px;
      padding: 10px 16px;
      font-size: 0.85rem;
      color: #fbbf24;
      display: flex;
      align-items: center;
      gap: 8px;
      width: 100%;
      text-align: right;
    }

    /* ── Equipment section ── */
    .equip-title {
      font-size: 1.4rem;
      font-weight: 900;
      color: white;
      margin-bottom: 6px;
    }
    .equip-sub {
      font-size: 0.85rem;
      color: rgba(255,255,255,0.35);
      margin-bottom: 20px;
    }

    /* ── Availability date picker ── */
    .date-picker-row {
      display: flex;
      align-items: center;
      gap: 14px;
      flex-wrap: wrap;
      background: rgba(255,255,255,0.04);
      border: 1px solid rgba(255,255,255,0.08);
      border-radius: 14px;
      padding: 12px 18px;
      margin-bottom: 16px;
    }

    .date-picker-label {
      font-size: 0.9rem;
      font-weight: 700;
      color: rgba(255,255,255,0.7);
    }

    .date-picker-row input[type="date"] {
      width: auto;
      min-width: 180px;
      color-scheme: dark;
      letter-spacing: 0;
      font-size: 1rem;
    }

    .date-hint {
      font-size: 0.8rem;
      color: #5eead4;
      font-weight: 600;
    }

    .filter-tabs {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 20px;

      button {
        padding: 8px 16px;
        border-radius: 20px;
        border: 1px solid rgba(255,255,255,0.1);
        background: rgba(255,255,255,0.05);
        color: rgba(255,255,255,0.5);
        font-size: 0.82rem;
        font-weight: 600;
        cursor: pointer;
        font-family: inherit;
        transition: all 0.15s;

        &:hover { border-color: rgba(13,148,136,0.4); color: rgba(255,255,255,0.8); }
        &.active {
          background: rgba(13,148,136,0.2);
          border-color: #0d9488;
          color: #5eead4;
        }
      }
    }

    .equip-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
      gap: 12px;
      max-height: 50vh;
      overflow-y: auto;
      padding: 4px 2px;
    }

    .equip-card {
      background: rgba(255,255,255,0.04);
      border: 1.5px solid rgba(255,255,255,0.08);
      border-radius: 14px;
      padding: 16px;
      cursor: pointer;
      transition: all 0.18s;
      position: relative;

      &:hover:not(.equip-card--loaned) {
        border-color: rgba(13,148,136,0.4);
        background: rgba(13,148,136,0.06);
      }

      &--selected {
        border-color: #0d9488;
        background: rgba(13,148,136,0.12);
        box-shadow: 0 0 0 2px rgba(13,148,136,0.2);
      }

      &--loaned {
        opacity: 0.4;
        cursor: not-allowed;
      }
    }

    .equip-card-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }

    .equip-cat {
      font-size: 0.65rem;
      font-weight: 700;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      color: rgba(255,255,255,0.3);
    }

    .equip-check {
      width: 20px;
      height: 20px;
      background: #0d9488;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 0.7rem;
      color: white;
      font-weight: 900;
      flex-shrink: 0;
    }

    .equip-busy {
      font-size: 0.65rem;
      font-weight: 700;
      color: #ff6b6b;
      background: rgba(255,0,0,0.1);
      padding: 2px 7px;
      border-radius: 10px;
    }

    .equip-name {
      font-size: 0.92rem;
      font-weight: 700;
      color: rgba(255,255,255,0.85);
      margin-bottom: 4px;
      line-height: 1.3;
    }

    .equip-barcode {
      font-size: 0.7rem;
      font-family: monospace;
      color: rgba(255,255,255,0.2);
    }

    /* Cart bar */
    .cart-bar {
      position: sticky;
      bottom: 0;
      margin-top: 20px;
      background: rgba(13,148,136,0.15);
      border: 1px solid rgba(13,148,136,0.3);
      backdrop-filter: blur(12px);
      border-radius: 16px;
      padding: 14px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      color: #5eead4;
      font-weight: 700;
      font-size: 0.9rem;

      .kiosk-btn { width: auto; height: 42px; padding: 0 24px; font-size: 0.9rem; }
    }

    /* ── Confirm ── */
    .confirm-list {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .confirm-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 10px 14px;
      background: rgba(255,255,255,0.04);
      border-radius: 10px;
      border: 1px solid rgba(255,255,255,0.06);
    }

    .confirm-name {
      font-size: 0.92rem;
      font-weight: 700;
      color: rgba(255,255,255,0.85);
    }

    .confirm-cat {
      font-size: 0.72rem;
      color: rgba(255,255,255,0.3);
    }

    .confirm-dates {
      width: 100%;
      label {
        font-size: 0.8rem;
        font-weight: 700;
        color: rgba(255,255,255,0.5);
        display: block;
      }
      input {
        color-scheme: dark;
      }
    }

    /* ── Menu of self-service actions ── */
    .action-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      width: 100%;
      margin-top: 8px;
    }
    .action-grid .kiosk-btn--alt {
      background: rgba(255,255,255,0.08);
      border: 1px solid rgba(255,255,255,0.14);
      color: white;
      box-shadow: none;
      &:hover:not(:disabled) { background: rgba(13,148,136,0.18); border-color: rgba(13,148,136,0.5); }
    }
    .action-full { grid-column: 1 / -1; }

    .back-arrow {
      align-self: flex-start;
      background: none;
      border: none;
      color: #5eead4;
      font-family: inherit;
      font-size: 0.95rem;
      font-weight: 700;
      cursor: pointer;
      padding: 6px 2px;
      margin-bottom: 4px;
      &:hover { color: white; }
    }

    .action-list {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 55vh;
      overflow-y: auto;
      padding: 4px 2px;
    }
    .action-item {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 4px;
      width: 100%;
      padding: 16px 20px;
      border-radius: 14px;
      background: rgba(255,255,255,0.05);
      border: 1.5px solid rgba(255,255,255,0.1);
      color: rgba(255,255,255,0.9);
      font-family: inherit;
      font-size: 1rem;
      font-weight: 700;
      text-align: right;
      cursor: pointer;
      transition: all 0.18s;
      &:hover:not(:disabled) { border-color: rgba(13,148,136,0.5); background: rgba(13,148,136,0.08); }
      &:disabled { opacity: 0.4; cursor: not-allowed; }
    }
    .action-main { font-size: 1rem; }
    .action-sub { font-size: 0.8rem; color: rgba(255,255,255,0.45); font-weight: 600; }

    /* ── Success ── */
    .success-anim {
      width: 80px;
      height: 80px;
      svg { width: 100%; height: 100%; }
    }

    .success-ring {
      animation: draw-circle 0.6s ease forwards;
    }
    .success-check {
      animation: draw-check 0.4s 0.5s ease forwards;
    }

    @keyframes draw-circle {
      to { stroke-dashoffset: 0; }
    }
    @keyframes draw-check {
      to { stroke-dashoffset: 0; }
    }

    .success-items {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: center;
      width: 100%;
    }

    .success-chip {
      background: rgba(16,185,129,0.12);
      border: 1px solid rgba(16,185,129,0.25);
      border-radius: 20px;
      padding: 5px 14px;
      font-size: 0.8rem;
      font-weight: 600;
      color: #6ee7b7;
    }
  `],
})
export class KioskComponent implements OnInit, OnDestroy {
  step = signal<KioskStep>('id');
  isIdle = signal(true);

  /** ברכת קיוסק — מתחלפת לפי שעת היום */
  greeting = signal(this.computeGreeting());
  private greetingInterval: any;

  private computeGreeting(): string {
    const h = Number(new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Jerusalem', hour: 'numeric', hour12: false,
    }).format(new Date()));
    if (h < 6) return 'לילה טוב';
    if (h < 12) return 'בוקר טוב ומתוק';
    if (h < 17) return 'צהריים טובים';
    return 'ערב טוב ומנוחה טובה';
  }
  student = signal<any | null>(null);
  equipment = signal<KioskEquipment[]>([]);
  activeCategory = signal<string>('הכל');
  cartItems = signal<KioskEquipment[]>([]);
  submitting = signal(false);

  // ── שירותים עצמיים: אישור, מבחן, תשלום ──
  openExams = signal<KioskOpenExam[]>([]);
  charges = signal<KioskCharge[]>([]);
  paying = signal(false);
  actionError = signal('');
  doneTitle = signal('');
  doneSub = signal('');
  /** חיוב שממתין לשמירת כרטיס — אחרי השמירה הוא יחויב אוטומטית */
  private pendingCharge: KioskCharge | null = null;

  idInput = '';
  lookupError = signal('');
  confirmError = signal('');
  returnDate = '';

  // Availability date — shows what's free on this future date
  availabilityDate = signal<string>('');

  readonly todayStr = localDateStr(new Date());
  readonly tomorrowStr = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return localDateStr(d);
  })();
  readonly maxReturnStr = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return localDateStr(d);
  })();
  readonly maxDateStr = this.maxReturnStr;

  // Loan start = availability date if in future, else today
  loanStartDate(): string {
    return this.availabilityDate() > this.todayStr ? this.availabilityDate() : this.todayStr;
  }

  // Max return = loan start + 14 days
  loanMaxReturn(): string {
    const d = new Date(this.loanStartDate() + 'T00:00:00');
    d.setDate(d.getDate() + 14);
    return localDateStr(d);
  }

  private idleTimer: any;
  paymentEnabled = signal(true);
  savedCard = signal<SavedPaymentCard | null>(null);
  showCardDialog = signal(false);

  categories: string[] = ['הכל'];

  cart = this.cartItems;

  filteredEquipment = computed(() => {
    const cat = this.activeCategory();
    if (cat === 'הכל') return this.equipment();
    return this.equipment().filter(e => e.category === cat);
  });

  constructor(private http: HttpClient, private router: Router, private api: ApiService, private auth: AuthService) {
    this.availabilityDate.set(this.todayStr);
  }

  ngOnInit() {
    this.api.getPaymentConfig().subscribe({ next: (c) => this.paymentEnabled.set(c.enabled), error: () => {} });
    // Request fullscreen
    document.documentElement.requestFullscreen?.().catch(() => {});
    this.loadEquipment();
    this.startIdleTimer();
    this.greetingInterval = setInterval(() => this.greeting.set(this.computeGreeting()), 60000);
  }

  ngOnDestroy() {
    clearTimeout(this.idleTimer);
    clearInterval(this.greetingInterval);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  }

  resetIdleTimer() {
    this.isIdle.set(false);
    clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => this.goIdle(), 120_000); // 2 min idle
  }

  /** לחיצות בתוך עמוד התשלום (iframe) לא מגיעות לקיוסק — לא נכנסים למסך המנוחה באמצע שמירת כרטיס */
  private goIdle() {
    if (this.showCardDialog()) { this.resetIdleTimer(); return; }
    this.isIdle.set(true);
  }

  needsCard(): boolean {
    return this.paymentEnabled() && loanMayCharge('loan', this.cartItems());
  }

  onCardSaved(card: SavedPaymentCard) {
    this.savedCard.set(card);
    this.showCardDialog.set(false);
    this.confirmError.set('');
    this.resetIdleTimer();
    const charge = this.pendingCharge;
    this.pendingCharge = null;
    if (charge) this.payCharge(charge);
  }

  cancelCardDialog() {
    this.showCardDialog.set(false);
    this.pendingCharge = null;
  }

  backToStudent() {
    this.actionError.set('');
    this.step.set('student');
  }

  finishWith(title: string, sub: string) {
    this.doneTitle.set(title);
    this.doneSub.set(sub);
    this.step.set('done');
  }

  showExams() {
    this.actionError.set('');
    this.http.get<KioskOpenExam[]>(`/api/kiosk/exams/${this.student()?.id_number}`).subscribe({
      next: list => { this.openExams.set(list); this.step.set('exam'); },
      error: () => this.actionError.set('לא ניתן לטעון את המבחנים'),
    });
  }

  registerExam(exam: KioskOpenExam) {
    if (this.submitting()) return;
    this.submitting.set(true);
    this.actionError.set('');
    this.http.post(`/api/kiosk/exams/${exam.id}/register`, { id_number: this.student()?.id_number }).subscribe({
      next: () => {
        this.submitting.set(false);
        this.finishWith('נרשמת למבחן', exam.name + (exam.exam_date ? ' · ' + exam.exam_date : ''));
      },
      error: (err) => {
        this.submitting.set(false);
        this.actionError.set(err.error?.error || 'שגיאה בהרשמה');
      },
    });
  }

  openFees() {
    this.actionError.set('');
    this.http.get<KioskCharge[]>(`/api/kiosk/fees/${this.student()?.id_number}`).subscribe({
      next: list => { this.charges.set(list); this.step.set('fees'); },
      error: () => this.actionError.set('לא ניתן לטעון את החיובים'),
    });
  }

  payCharge(charge: KioskCharge) {
    if (this.paying() || !this.paymentEnabled()) return;
    this.paying.set(true);
    this.actionError.set('');
    const body = {
      id_number: this.student()?.id_number,
      payment_method_id: this.savedCard()?.paymentMethodId ?? null,
    };
    this.http.post<any>(`/api/kiosk/fees/charges/${charge.charge_id}/pay`, body).subscribe({
      next: (res) => {
        this.paying.set(false);
        if (res?.ok === false) {
          this.actionError.set(res.message || 'החיוב נדחה. אפשר לנסות כרטיס אחר או לפנות למזכירות');
          return;
        }
        this.finishWith('התשלום בוצע בהצלחה!', `${charge.title} · ${charge.balance} ₪`);
      },
      error: (err) => {
        this.paying.set(false);
        if (err.error?.needsCard) {
          // אין כרטיס שמור: פותחים שמירת כרטיס ואז מחייבים את אותו חיוב
          this.pendingCharge = charge;
          this.showCardDialog.set(true);
          return;
        }
        this.actionError.set(err.error?.error || 'שגיאה בתשלום');
      },
    });
  }


  startIdleTimer() {
    this.idleTimer = setTimeout(() => this.isIdle.set(true), 5000);
  }

  lookupStudent() {
    const rawValue = this.idInput.trim();
    const barcodeMatch = /^STU-(.+)$/i.exec(rawValue);
    const id = barcodeMatch ? barcodeMatch[1] : rawValue;
    if (!id) return;
    this.lookupError.set('');
    this.http.get<any>(`/api/students/${id}`).subscribe({
      next: s => { this.student.set(s); this.loadMyApprovals(s.id_number); this.step.set('student'); },
      error: () => this.lookupError.set('תעודת הזהות לא נמצאה במערכת'),
    });
  }

  goToEquipment() {
    this.loadEquipment(this.availabilityDate());
    this.step.set('select-equipment');
  }

  onAvailabilityChange(date: string) {
    if (!date) return;
    this.availabilityDate.set(date);
    // Clear cart when changing date — items might not be available then
    this.cartItems.set([]);
    this.loadEquipment(date);
  }

  private loadEquipment(date?: string) {
    const url = date && date !== this.todayStr ? `/api/equipment?date=${date}` : '/api/equipment';
    this.http.get<KioskEquipment[]>(url).subscribe({
      next: list => {
        // Exclude personal cameras and laptops from kiosk
        const filtered = list.filter(e =>
          e.category !== 'מחשב נייד' &&
          e.category !== 'מצלמות אישיות' &&
          !(e.category === 'ציוד צילום' && e.subcategory === 'מצלמות אישיות')
        );
        this.equipment.set(filtered);
        const cats = ['הכל', ...new Set(filtered.map(e => e.category).filter(Boolean))];
        this.categories = cats;
      },
      error: () => {},
    });
  }

  isSelected(id: number): boolean {
    return this.cartItems().some(e => e.id === id);
  }

  toggleItem(eq: KioskEquipment) {
    if (eq.is_loaned) return;
    if (this.isSelected(eq.id)) {
      this.cartItems.update(list => list.filter(e => e.id !== eq.id));
    } else {
      this.cartItems.update(list => [...list, eq]);
    }
  }

  goToConfirm() {
    // Default return date: day after the selected availability date
    const base = new Date(this.availabilityDate() + 'T00:00:00');
    base.setDate(base.getDate() + 1);
    this.returnDate = localDateStr(base);
    this.step.set('confirm');
  }

  submitLoans() {
    if (!this.returnDate || this.submitting()) return;
    const student = this.student();
    if (!student) return;
    const card = this.needsCard() ? this.savedCard() : null;
    if (this.needsCard() && !card) { this.confirmError.set('יש לשמור כרטיס אשראי לפני האישור'); return; }
    this.submitting.set(true);
    this.confirmError.set('');

    // If availability date is in the future, the loan starts that day
    const loanDate = this.availabilityDate() > this.todayStr ? this.availabilityDate() : this.todayStr;

    const loans = this.cartItems().map(eq => this.http.post('/api/loans', {
      equipment_id: eq.id,
      borrower_name: student.name,
      borrower_phone: student.phone || '',
      borrower_id_number: student.id_number,
      loan_date: loanDate,
      expected_return: this.returnDate,
      loan_type: 'loan',
      notes: 'קיוסק עצמאי',
      payment_method_id: card?.paymentMethodId ?? null,
    }));

    // Submit all in parallel
    let done = 0;
    let errors = 0;
    for (const req of loans) {
      req.subscribe({
        next: () => { done++; if (done + errors === loans.length) this.onSubmitDone(errors); },
        error: () => { errors++; if (done + errors === loans.length) this.onSubmitDone(errors); },
      });
    }
    if (loans.length === 0) this.onSubmitDone(0);
  }

  private onSubmitDone(errors: number) {
    this.submitting.set(false);
    if (errors > 0) {
      this.confirmError.set(`${errors} פריטים לא הושאלו — ייתכן שכבר תפוסים`);
    } else {
      this.step.set('success');
    }
  }

  // ── בקשת אישור מהקיוסק ──
  readonly OTHER_APPROVAL = -1;
  approvalTypes = signal<{ id: number; name: string }[]>([]);
  approvalTypeId: number | null = null;
  approvalOther = '';
  approvalReason = '';
  approvalNotes = '';
  approvalError = signal('');

  myApprovals = signal<{ id: number; approval_type_name: string; approval_type_kind?: string; requested_type?: string; status: string; created_at: string; reviewed_at?: string | null; issued_at?: string | null }[]>([]);
  // הודעה בולטת לתלמידה על אישור שאושר בחודש האחרון (מאושר = בהכנה, הופק = מוכן לאיסוף)
  approvedNotices = computed(() => {
    const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
    return this.myApprovals().filter(a => {
      if (a.status !== 'approved' && a.status !== 'issued') return false;
      const when = Date.parse(a.issued_at || a.reviewed_at || a.created_at);
      return Number.isNaN(when) || when >= since;
    });
  });

  /** חשבון הקיוסק צריך הרשאת צפייה והוספה ב"אישורים" כדי להציג ולשלוח בקשות */
  canUseApprovals(): boolean {
    return this.auth.hasPermission('approvals', 'view') && this.auth.hasPermission('approvals', 'create');
  }

  loadMyApprovals(idNumber: string) {
    this.myApprovals.set([]);
    if (!this.canUseApprovals()) return;
    this.http.get<{ rows: any[] }>('/api/approval-requests', { params: { student_id: idNumber, per_page: 6 } }).subscribe({
      next: res => this.myApprovals.set(res.rows || []),
      error: () => this.myApprovals.set([]),
    });
  }

  statusLabel(status: string): string {
    return ({ pending: 'ממתין לטיפול', approved: 'אושר', issued: 'מוכן לאיסוף', rejected: 'נדחה' } as Record<string, string>)[status] || status;
  }

  goToApproval() {
    this.approvalTypeId = null;
    this.approvalOther = '';
    this.approvalReason = '';
    this.approvalNotes = '';
    this.approvalError.set('');
    this.http.get<{ id: number; name: string }[]>('/api/approval-types').subscribe({
      next: types => this.approvalTypes.set(types),
      error: () => this.approvalError.set('לא ניתן לטעון את סוגי האישורים כרגע'),
    });
    this.step.set('approval');
  }

  submitApproval() {
    const student = this.student();
    if (!student || this.submitting()) return;
    const isOther = this.approvalTypeId === this.OTHER_APPROVAL;
    if (this.approvalTypeId === null) { this.approvalError.set('יש לבחור איזה אישור'); return; }
    if (isOther && this.approvalOther.trim().length < 5) { this.approvalError.set('יש לפרט איזה אישור בדיוק את צריכה'); return; }
    if (!this.approvalReason.trim()) { this.approvalError.set('יש לכתוב למה צריך את האישור'); return; }
    // "אחר" נשלח עם הפירוט, והמזכירות יכולה ליצור ממנו סוג אישור חדש
    const parts = ['בקשה מהקיוסק'];
    parts.push(`סיבה: ${this.approvalReason.trim()}`);
    if (this.approvalNotes.trim()) parts.push(`הערות: ${this.approvalNotes.trim()}`);
    this.submitting.set(true);
    this.approvalError.set('');
    this.http.post('/api/approval-requests', {
      ...(isOther ? { requested_type: this.approvalOther.trim() } : { approval_type_id: this.approvalTypeId }),
      student_id_number: student.id_number,
      requester_note: parts.join(' · '),
    }).subscribe({
      next: () => { this.submitting.set(false); this.loadMyApprovals(student.id_number); this.step.set('approval-success'); },
      error: err => {
        this.submitting.set(false);
        this.approvalError.set(err?.error?.error || 'שליחת הבקשה נכשלה, נסי שוב');
      },
    });
  }

  reset() {
    this.step.set('id');
    this.idInput = '';
    this.student.set(null);
    this.cartItems.set([]);
    this.savedCard.set(null);
    this.showCardDialog.set(false);
    this.lookupError.set('');
    this.confirmError.set('');
    this.returnDate = '';
    this.availabilityDate.set(this.todayStr);
    this.actionError.set('');
    this.pendingCharge = null;
  }

  exitKiosk() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    this.router.navigate(['/']);
  }
}
