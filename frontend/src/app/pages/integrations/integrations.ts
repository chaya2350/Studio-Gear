import { Component, OnInit, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ApiService } from '../../services/api.service';

@Component({
  selector: 'app-integrations',
  imports: [CommonModule],
  template: `
<div class="page">
  <div class="page-header">
    <h1>🔗 אינטגרציות וייצוא</h1>
    <p class="page-subtitle">ייצוא נתוני המערכת לכלים חיצוניים</p>
  </div>

  <div class="section">
    <h2>📅 ייצוא ללוח שנה (iCalendar)</h2>
    <p class="section-desc">ייצוא אירועים לגוגל קלנדר, אאוטלוק, Apple Calendar ועוד. פתחי את הקישור בדפדפן או העתיקי אותו לתוכנה שלך.</p>

    <div class="integrations-grid">
      @for (item of integrations(); track item.id) {
        <div class="integration-card card">
          <div class="int-icon">{{ item.icon }}</div>
          <div class="int-info">
            <strong>{{ item.name }}</strong>
            <p>{{ item.description }}</p>
          </div>
          <div class="int-actions">
            <a [href]="item.url" class="btn btn-primary btn-sm" download>
              ⬇️ הורדה
            </a>
            <button class="btn btn-secondary btn-sm" (click)="copyUrl(item.url, item.id)">
              {{ copied() === item.id ? '✓ הועתק' : '📋 העתק קישור' }}
            </button>
          </div>
        </div>
      }
    </div>
  </div>

  <div class="section">
    <h2>📊 ייצוא נתונים (CSV)</h2>
    <div class="integrations-grid">
      <div class="integration-card card">
        <div class="int-icon">📦</div>
        <div class="int-info">
          <strong>דוח השאלות</strong>
          <p>כל ההשאלות — פעילות וסגורות — בפורמט CSV מלא</p>
        </div>
        <div class="int-actions">
          <a href="/api/reports/loans.csv" class="btn btn-primary btn-sm" download>
            ⬇️ הורדה
          </a>
        </div>
      </div>
    </div>
  </div>

  <div class="section">
    <h2>📱 כניסה עם Google</h2>
    <div class="card info-card">
      <p>כניסה עם גוגל מאפשרת למשתמשות להתחבר עם חשבון Google שלהן במקום סיסמה.</p>
      <ul>
        <li>יש להגדיר <code>GOOGLE_CLIENT_ID</code> במשתני הסביבה של השרת</li>
        <li>הכניסה מקשרת רק לאימייל קיים במערכת — לא יוצרת משתמשות חדשות</li>
        <li>לפרטים נוספים ראי את ה-README</li>
      </ul>
      <div class="google-status" [class.active]="googleEnabled()">
        {{ googleEnabled() ? '✓ כניסה עם Google מופעלת' : '⚠ כניסה עם Google לא מוגדרת' }}
      </div>
    </div>
  </div>

  <div class="section">
    <h2>🔔 התראות Push</h2>
    <div class="card info-card">
      <p>התראות Push מאפשרות קבלת התראות ישירות בדפדפן על אירועים חשובים.</p>
      <ul>
        <li>יש לייצר מפתחות VAPID: <code>npx web-push generate-vapid-keys</code></li>
        <li>הגדירי <code>VAPID_PUBLIC_KEY</code>, <code>VAPID_PRIVATE_KEY</code>, <code>VAPID_EMAIL</code></li>
        <li>כל משתמשת יכולה להפעיל/לכבות התראות בהגדרות האישיות</li>
      </ul>
      <a href="/notification-settings" class="btn btn-primary btn-sm">הגדרות התראות</a>
    </div>
  </div>
</div>
  `,
  styles: [`
.page { padding: 24px; max-width: 960px; margin: 0 auto; }
.page-header { margin-bottom: 28px; }
.page-header h1 { font-size: 2rem; margin: 0 0 8px; }
.page-subtitle { color: var(--text-muted); margin: 0; }

.section { margin-bottom: 36px; }
.section h2 { font-size: 1.2rem; margin: 0 0 8px; }
.section-desc { color: var(--text-muted); font-size: 0.9rem; margin: 0 0 16px; }

.integrations-grid { display: grid; gap: 14px; }
.integration-card { display: flex; align-items: center; gap: 16px; padding: 16px 20px; }
.int-icon { font-size: 2.5rem; }
.int-info { flex: 1; }
.int-info strong { display: block; margin-bottom: 4px; font-size: 1rem; }
.int-info p { margin: 0; font-size: 0.85rem; color: var(--text-muted); }
.int-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.btn-sm { padding: 6px 12px; font-size: 0.82rem; }

.info-card { padding: 20px; }
.info-card p { margin: 0 0 12px; }
.info-card ul { margin: 0 0 16px; padding-inline-start: 20px; }
.info-card li { margin-bottom: 6px; font-size: 0.9rem; color: var(--text-muted); }
code { background: var(--surface-2); padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 0.85rem; }

.google-status { display: inline-block; padding: 6px 14px; border-radius: 20px; font-size: 0.85rem;
  background: #f3f4f6; color: #6b7280; }
.google-status.active { background: #d1fae5; color: #065f46; }
  `]
})
export class IntegrationsComponent implements OnInit {
  integrations = signal<any[]>([]);
  copied = signal<string | null>(null);
  googleEnabled = signal(false);

  constructor(private api: ApiService) {}

  ngOnInit() {
    this.api.getIntegrations().subscribe({ next: items => this.integrations.set(items), error: () => {} });
    // Check Google auth
    this.api.http.get<{ enabled: boolean }>('/api/auth/google-config').subscribe({
      next: cfg => this.googleEnabled.set(cfg.enabled),
      error: () => {}
    });
  }

  copyUrl(url: string, id: string) {
    const full = window.location.origin + url;
    navigator.clipboard.writeText(full).then(() => {
      this.copied.set(id);
      setTimeout(() => this.copied.set(null), 2000);
    });
  }
}
