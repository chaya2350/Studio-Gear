import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

// מסך שמוצג כשזמן ההתנסות של משתמש דמו נגמר
@Component({
  selector: 'app-demo-ended',
  imports: [RouterLink],
  template: `
    <section class="ended">
      <div class="ended-card">
        <div class="ended-badge" aria-hidden="true">✨</div>
        <h1>מקוות שנהניתם!</h1>
        <p class="lead">זמן ההתנסות שלכם במערכת הסתיים.</p>
        <p class="text">
          תודה שהתנסיתם במערכת הניהול לסמינרים. נשמח לספר לכם עוד, להתאים את המערכת למוסד שלכם
          ולהמשיך יחד מכאן.
        </p>
        <a class="contact-btn" [href]="mailto">
          <span aria-hidden="true">✉</span>
          ליצירת קשר: <span class="email">{{ email }}</span>
        </a>
        <p class="hint">כתבו לנו במייל, ונחזור אליכם בהקדם.</p>
        <div class="ended-footer">
          <img src="/MCP.png" alt="MCP" />
          <a routerLink="/login" class="back-link">חזרה למסך הכניסה</a>
        </div>
      </div>
    </section>
  `,
  styles: [`
    :host { display: block; }
    .ended {
      min-height: 100vh; display: grid; place-items: center; padding: 32px 16px; box-sizing: border-box;
      background: radial-gradient(1200px 600px at 80% -10%, #ccfbf1 0%, transparent 60%),
                  radial-gradient(900px 500px at 0% 110%, #e0e7ff 0%, transparent 55%), #f8fafc;
    }
    .ended-card {
      width: min(560px, 100%); text-align: center; background: #fff; border-radius: 24px;
      padding: 44px 36px 28px; box-shadow: 0 24px 60px rgba(15, 23, 42, 0.12); border-top: 6px solid #0d9488;
    }
    .ended-badge {
      width: 72px; height: 72px; margin: 0 auto 18px; border-radius: 50%; display: grid; place-items: center;
      font-size: 34px; background: linear-gradient(135deg, #ccfbf1, #e0e7ff);
    }
    h1 { margin: 0 0 8px; font-size: 2rem; color: #0f172a; }
    .lead { margin: 0 0 16px; font-size: 1.15rem; font-weight: 700; color: #0d9488; }
    .text { margin: 0 auto 26px; max-width: 420px; color: #475569; line-height: 1.7; }
    .contact-btn {
      display: inline-flex; align-items: center; gap: 8px; padding: 14px 26px; border-radius: 14px;
      background: linear-gradient(135deg, #0d9488, #0891b2); color: #fff; font-weight: 700; text-decoration: none;
      box-shadow: 0 10px 24px rgba(13, 148, 136, 0.3);
    }
    .contact-btn:hover { filter: brightness(1.05); }
    .email { direction: ltr; unicode-bidi: embed; }
    .hint { margin: 14px 0 0; color: #64748b; font-size: 0.88rem; }
    .ended-footer {
      margin-top: 30px; padding-top: 18px; border-top: 1px solid #e2e8f0;
      display: flex; align-items: center; justify-content: space-between; gap: 12px;
    }
    .ended-footer img { height: 40px; border-radius: 8px; }
    .back-link { color: #64748b; font-size: 0.85rem; }
  `]
})
export class DemoEndedComponent {
  readonly email = 'mcpsmartcode@gmail.com';
  readonly mailto = `mailto:${this.email}?subject=${encodeURIComponent('המשך שימוש במערכת אחרי ההתנסות')}`;
}
