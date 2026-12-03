import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PushNotificationService } from '../../services/push-notification.service';

@Component({
  selector: 'app-notification-settings',
  imports: [CommonModule, FormsModule],
  template: `
<div class="page">
  <div class="page-header">
    <h1>🔔 הגדרות התראות</h1>
    <p class="page-subtitle">נהלי את ההתראות שתקבלי מהמערכת</p>
  </div>

  <div class="cards-grid">
    <!-- Push Notifications Status -->
    <div class="card">
      <div class="card-header">
        <h2>התראות דפדפן</h2>
      </div>

      <div class="card-body">
        @if (!push.supported()) {
          <div class="alert alert-warning">
            <strong>הדפדפן שלך לא תומך בהתראות</strong>
            <p>התראות Push זמינות בגרסאות מודרניות של Chrome, Firefox, Edge ו-Safari.</p>
          </div>
        } @else {
          <div class="status-box" [class.active]="push.subscribed()">
            <div class="status-indicator">
              @if (push.subscribed()) {
                <span class="indicator active"></span>
                <strong>התראות מופעלות</strong>
              } @else {
                <span class="indicator"></span>
                <strong>התראות כבויות</strong>
              }
            </div>
            
            <div class="status-info">
              @if (push.permission() === 'denied') {
                <p class="text-muted">ההרשאה נדחתה. יש לאפשר התראות בהגדרות הדפדפן.</p>
              } @else if (push.permission() === 'default') {
                <p class="text-muted">לחצי על "הפעלה" כדי לקבל התראות על אירועים חשובים.</p>
              } @else if (push.subscribed()) {
                <p class="text-muted">את מקבלת התראות על אירועים לפי ההעדפות שלך למטה.</p>
              }
            </div>

            <div class="status-actions">
              @if (!push.subscribed() && push.permission() !== 'denied') {
                <button class="btn btn-primary" (click)="enableNotifications()" [disabled]="loading()">
                  @if (loading()) { מפעילה... } @else { הפעלת התראות }
                </button>
              } @else if (push.subscribed()) {
                <button class="btn btn-secondary" (click)="disableNotifications()" [disabled]="loading()">
                  ביטול התראות
                </button>
                <button class="btn btn-secondary" (click)="testNotification()" [disabled]="loading()">
                  שליחת התראת בדיקה
                </button>
              }
            </div>
          </div>
        }
      </div>
    </div>

    <!-- Notification Preferences -->
    @if (push.supported() && push.subscribed() && prefs()) {
      <div class="card">
        <div class="card-header">
          <h2>העדפות התראות</h2>
        </div>

        <div class="card-body">
          <div class="preferences-list">
            <div class="pref-item">
              <div class="pref-info">
                <strong>מצב כללי</strong>
                <p>האם לקבל התראות בכלל</p>
              </div>
              <label class="toggle">
                <input type="checkbox" [(ngModel)]="prefs().enabled" (change)="savePreferences()">
                <span class="toggle-slider"></span>
              </label>
            </div>

            <div class="pref-item" [class.disabled]="!prefs().enabled">
              <div class="pref-info">
                <strong>משימות להיום</strong>
                <p>התראה כשיש לך משימות שמתוכננות להיום</p>
              </div>
              <label class="toggle">
                <input type="checkbox" [(ngModel)]="prefs().tasks_due_today" (change)="savePreferences()" [disabled]="!prefs().enabled">
                <span class="toggle-slider"></span>
              </label>
            </div>

            <div class="pref-item" [class.disabled]="!prefs().enabled">
              <div class="pref-info">
                <strong>ציוד באיחור</strong>
                <p>התראה על ציוד שלא הוחזר במועד</p>
              </div>
              <label class="toggle">
                <input type="checkbox" [(ngModel)]="prefs().equipment_overdue" (change)="savePreferences()" [disabled]="!prefs().enabled">
                <span class="toggle-slider"></span>
              </label>
            </div>

            <div class="pref-item" [class.disabled]="!prefs().enabled">
              <div class="pref-info">
                <strong>ציוד צפוי לחזור</strong>
                <p>התראה על ציוד שאמור לחזור מחר</p>
              </div>
              <label class="toggle">
                <input type="checkbox" [(ngModel)]="prefs().equipment_due_soon" (change)="savePreferences()" [disabled]="!prefs().enabled">
                <span class="toggle-slider"></span>
              </label>
            </div>

            <div class="pref-item" [class.disabled]="!prefs().enabled">
              <div class="pref-info">
                <strong>הודעות חדשות</strong>
                <p>התראה כשמישהי שולחת לך הודעה</p>
              </div>
              <label class="toggle">
                <input type="checkbox" [(ngModel)]="prefs().new_messages" (change)="savePreferences()" [disabled]="!prefs().enabled">
                <span class="toggle-slider"></span>
              </label>
            </div>

            <div class="pref-item" [class.disabled]="!prefs().enabled">
              <div class="pref-info">
                <strong>בקשות גישה לדפים</strong>
                <p>התראה כשמישהי מבקשת גישה לדף שלך</p>
              </div>
              <label class="toggle">
                <input type="checkbox" [(ngModel)]="prefs().page_access_requests" (change)="savePreferences()" [disabled]="!prefs().enabled">
                <span class="toggle-slider"></span>
              </label>
            </div>

            <div class="pref-item" [class.disabled]="!prefs().enabled">
              <div class="pref-info">
                <strong>מבחן מחר</strong>
                <p>תזכורת על מבחנים מתוכננים למחרת</p>
              </div>
              <label class="toggle">
                <input type="checkbox" [(ngModel)]="prefs().exam_tomorrow" (change)="savePreferences()" [disabled]="!prefs().enabled">
                <span class="toggle-slider"></span>
              </label>
            </div>
          </div>

          @if (saveStatus()) {
            <div class="save-status" [class.success]="saveStatus() === 'success'">
              {{ saveStatus() === 'success' ? '✓ ההעדפות נשמרו' : '⚠ שגיאה בשמירה' }}
            </div>
          }
        </div>
      </div>
    }

    <!-- Notification Log -->
    @if (push.subscribed() && log().length) {
      <div class="card">
        <div class="card-header">
          <h2>היסטוריית התראות</h2>
        </div>

        <div class="card-body">
          <div class="notification-log">
            @for (item of log(); track item.id) {
              <div class="log-item" [class.unread]="!item.read_at">
                <div class="log-icon">🔔</div>
                <div class="log-content">
                  <strong>{{ item.title }}</strong>
                  <p>{{ item.body }}</p>
                  <span class="log-time">{{ formatTime(item.sent_at) }}</span>
                </div>
                @if (!item.read_at) {
                  <button class="btn-icon" (click)="markAsRead(item.id)" title="סמן כנקרא">
                    ✓
                  </button>
                }
              </div>
            }
          </div>
        </div>
      </div>
    }
  </div>
</div>
  `,
  styles: [`
.page { padding: 24px; max-width: 1000px; margin: 0 auto; }
.page-header { margin-bottom: 24px; }
.page-header h1 { font-size: 2rem; margin: 0 0 8px; }
.page-subtitle { color: var(--text-muted); font-size: 0.95rem; margin: 0; }

.cards-grid { display: grid; gap: 20px; }

.status-box { padding: 20px; border: 2px solid var(--border); border-radius: 12px; }
.status-box.active { border-color: var(--primary); background: var(--primary-light); }

.status-indicator { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.indicator { display: inline-block; width: 12px; height: 12px; border-radius: 50%; background: #ccc; }
.indicator.active { background: var(--primary); animation: pulse 2s infinite; }

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}

.status-actions { display: flex; gap: 10px; margin-top: 16px; flex-wrap: wrap; }

.preferences-list { display: grid; gap: 12px; }
.pref-item { display: flex; justify-content: space-between; align-items: center;
  padding: 14px; border: 1px solid var(--border); border-radius: 8px; transition: opacity 0.2s; }
.pref-item.disabled { opacity: 0.5; }
.pref-info strong { display: block; margin-bottom: 4px; }
.pref-info p { font-size: 0.85rem; color: var(--text-muted); margin: 0; }

.toggle { position: relative; display: inline-block; width: 48px; height: 26px; }
.toggle input { opacity: 0; width: 0; height: 0; }
.toggle-slider {
  position: absolute; cursor: pointer; top: 0; left: 0; right: 0; bottom: 0;
  background-color: #ccc; transition: 0.3s; border-radius: 26px;
}
.toggle-slider:before {
  position: absolute; content: ""; height: 20px; width: 20px; left: 3px; bottom: 3px;
  background-color: white; transition: 0.3s; border-radius: 50%;
}
.toggle input:checked + .toggle-slider { background-color: var(--primary); }
.toggle input:checked + .toggle-slider:before { transform: translateX(22px); }
.toggle input:disabled + .toggle-slider { opacity: 0.5; cursor: not-allowed; }

.save-status { margin-top: 12px; padding: 10px; border-radius: 6px; text-align: center;
  background: #fef3c7; color: #92400e; }
.save-status.success { background: #d1fae5; color: #065f46; }

.notification-log { display: grid; gap: 10px; max-height: 400px; overflow-y: auto; }
.log-item { display: flex; align-items: flex-start; gap: 12px; padding: 12px;
  border: 1px solid var(--border); border-radius: 8px; }
.log-item.unread { background: var(--primary-light); border-color: var(--primary); }
.log-icon { font-size: 1.5rem; }
.log-content { flex: 1; }
.log-content strong { display: block; margin-bottom: 4px; }
.log-content p { margin: 0; font-size: 0.9rem; color: var(--text-muted); }
.log-time { font-size: 0.75rem; color: var(--text-muted); }
.btn-icon { background: none; border: none; font-size: 1.2rem; cursor: pointer;
  color: var(--primary); padding: 4px 8px; }
.btn-icon:hover { background: var(--surface-2); border-radius: 4px; }
  `]
})
export class NotificationSettingsComponent implements OnInit {
  loading = signal(false);
  prefs = signal<any>(null);
  log = signal<any[]>([]);
  saveStatus = signal<string | null>(null);

  constructor(public push: PushNotificationService) {}

  async ngOnInit() {
    await this.push.initialize();
    if (this.push.subscribed()) {
      this.prefs.set(this.push.preferences());
      this.loadLog();
    }
  }

  async enableNotifications() {
    this.loading.set(true);
    try {
      const success = await this.push.subscribe();
      if (success) {
        await this.push.loadPreferences();
        this.prefs.set(this.push.preferences());
        this.loadLog();
      } else {
        alert('לא ניתן להפעיל התראות. ודאי שאישרת את ההרשאה.');
      }
    } catch (error) {
      console.error('Enable notifications failed:', error);
    } finally {
      this.loading.set(false);
    }
  }

  async disableNotifications() {
    if (!confirm('בטוחה שברצונך לבטל את ההתראות?')) return;
    
    this.loading.set(true);
    try {
      await this.push.unsubscribe();
      this.prefs.set(null);
      this.log.set([]);
    } finally {
      this.loading.set(false);
    }
  }

  async testNotification() {
    this.loading.set(true);
    try {
      await this.push.sendTestNotification();
    } catch (error) {
      alert('שגיאה בשליחת התראת בדיקה');
    } finally {
      this.loading.set(false);
    }
  }

  async savePreferences() {
    this.saveStatus.set(null);
    try {
      const updated = await this.push.updatePreferences(this.prefs());
      this.prefs.set(updated);
      this.saveStatus.set('success');
      setTimeout(() => this.saveStatus.set(null), 2000);
    } catch (error) {
      this.saveStatus.set('error');
      setTimeout(() => this.saveStatus.set(null), 3000);
    }
  }

  async loadLog() {
    try {
      const items = await this.push.getLog(30);
      this.log.set(items);
    } catch (error) {
      console.error('Failed to load log:', error);
    }
  }

  async markAsRead(id: number) {
    try {
      await this.push.markAsRead(id);
      this.log.set(this.log().map(item => item.id === id ? { ...item, read_at: new Date().toISOString() } : item));
    } catch (error) {
      console.error('Failed to mark as read:', error);
    }
  }

  formatTime(dateStr: string): string {
    const date = new Date(dateStr);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    
    if (diffMins < 1) return 'עכשיו';
    if (diffMins < 60) return `לפני ${diffMins} דקות`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `לפני ${diffHours} שעות`;
    const diffDays = Math.floor(diffHours / 24);
    return `לפני ${diffDays} ימים`;
  }
}
