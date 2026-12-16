import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../services/auth.service';

interface DemoAccount {
  id: number;
  name: string;
  email: string;
  note: string;
  created_at: string;
  expires_at: string;
  expired: boolean;
  days_left: number;
  password?: string;
}

// ניהול משתמשי דמו: רק בעלת המערכת. כל סיסמה תקפה לשבוע.
@Component({
  selector: 'app-demo-users',
  imports: [CommonModule, FormsModule],
  template: `
<div class="page-header">
  <div>
    <h1>משתמשי דמו</h1>
    <p class="subtitle">כל משתמש מקבל סיסמה שתקפה לשבוע. בסוף השבוע הכניסה נחסמת ומוצג מסך "תם זמן ההתנסות".</p>
  </div>
</div>

@if (!auth.user()?.is_demo_owner) {
  <div class="card"><p class="muted">המסך הזה פתוח רק לבעלת המערכת.</p></div>
} @else {
  <div class="card">
    <h2 class="card-title">משתמש דמו חדש</h2>
    <form class="create-form" (ngSubmit)="create()">
      <label>שם (למשל שם המוסד)<input name="name" [(ngModel)]="form.name" required maxlength="80" placeholder="סמינר ..."></label>
      <label>אימייל לכניסה<input name="email" type="email" [(ngModel)]="form.email" required maxlength="120" dir="ltr" placeholder="name@example.com"></label>
      <label>הערה (לא חובה)<input name="note" [(ngModel)]="form.note" maxlength="200" placeholder="איש קשר, טלפון..."></label>
      <button class="btn btn-primary" type="submit" [disabled]="busy()">יצירת משתמש לשבוע</button>
    </form>
    @if (error()) { <p class="error">{{ error() }}</p> }
  </div>

  @if (created(); as c) {
    <div class="card created">
      <h2 class="card-title">פרטי הכניסה של {{ c.name }}</h2>
      <p class="muted">הסיסמה מוצגת רק עכשיו. כדאי להעתיק ולשלוח אותה ללקוח.</p>
      <div class="cred"><span>אימייל</span><code dir="ltr">{{ c.email }}</code></div>
      <div class="cred"><span>סיסמה</span><code dir="ltr">{{ c.password }}</code></div>
      <div class="cred"><span>בתוקף עד</span><strong>{{ c.expires_at | date:'dd/MM/yyyy HH:mm' }}</strong></div>
      <button class="btn btn-secondary" type="button" (click)="copy(c)">{{ copied() ? 'הועתק ✓' : 'העתקת הפרטים' }}</button>
    </div>
  }

  <div class="card">
    <h2 class="card-title">משתמשים ({{ accounts().length }})</h2>
    @if (!accounts().length) { <p class="muted">עדיין לא נוצרו משתמשי דמו.</p> }
    @if (accounts().length) {
      <table class="accounts">
        <thead><tr><th>שם</th><th>אימייל</th><th>תוקף</th><th>מצב</th><th></th></tr></thead>
        <tbody>
          @for (a of accounts(); track a.id) {
            <tr [class.expired]="a.expired">
              <td><strong>{{ a.name }}</strong>@if (a.note) {<div class="note">{{ a.note }}</div>}</td>
              <td dir="ltr" class="email">{{ a.email }}</td>
              <td>{{ a.expires_at | date:'dd/MM/yyyy' }}</td>
              <td>
                @if (a.expired) { <span class="pill pill-off">הסתיים</span> }
                @else { <span class="pill pill-on">נותרו {{ a.days_left }} ימים</span> }
              </td>
              <td><div class="actions">
                <button class="btn btn-sm btn-secondary" type="button" (click)="renew(a)" title="סיסמה חדשה ושבוע נוסף מהיום">שבוע נוסף</button>
                @if (!a.expired) { <button class="btn btn-sm btn-secondary" type="button" (click)="expire(a)">סיום עכשיו</button> }
                <button class="btn btn-sm btn-danger" type="button" (click)="remove(a)">מחיקה</button>
              </div></td>
            </tr>
          }
        </tbody>
      </table>
    }
  </div>
}
`,
  styles: [`
:host { display: block; max-width: 1000px; margin-inline: auto; }
.card { margin-bottom: 18px; }
.card-title { margin: 0 0 14px; font-size: 1.05rem; }
.create-form { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)) auto; gap: 12px; align-items: end; }
.create-form label { display: flex; flex-direction: column; gap: 6px; font-size: 0.85rem; font-weight: 600; color: var(--text-muted); }
.create-form input { padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); font: inherit; background: var(--surface); color: var(--text); }
@media (max-width: 900px) { .create-form { grid-template-columns: 1fr; } }
.error { color: var(--danger, #b91c1c); margin: 10px 0 0; }
.muted { color: var(--text-muted); margin: 0 0 10px; }
.created { border: 2px solid var(--primary); }
.cred { display: flex; gap: 12px; align-items: center; padding: 6px 0; }
.cred span { min-width: 80px; color: var(--text-muted); }
.cred code { font-size: 1rem; padding: 4px 10px; background: var(--surface-2); border-radius: 8px; }
.accounts { width: 100%; border-collapse: collapse; }
.accounts th { text-align: right; font-size: 0.8rem; color: var(--text-muted); padding: 8px; border-bottom: 1px solid var(--border); }
.accounts td { padding: 10px 8px; border-bottom: 1px solid var(--border); vertical-align: middle; }
.accounts tr.expired td { opacity: 0.65; }
.email { text-align: left; }
.note { font-size: 0.78rem; color: var(--text-muted); }
.pill { padding: 3px 10px; border-radius: 20px; font-size: 0.78rem; font-weight: 700; white-space: nowrap; }
.pill-on { background: #dcfce7; color: #166534; }
.pill-off { background: #fee2e2; color: #991b1b; }
.actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
.btn-sm { padding: 5px 10px; font-size: 0.78rem; }
`]
})
export class DemoUsersComponent implements OnInit {
  readonly auth = inject(AuthService);
  private http = inject(HttpClient);

  accounts = signal<DemoAccount[]>([]);
  created = signal<DemoAccount | null>(null);
  error = signal('');
  busy = signal(false);
  copied = signal(false);
  form = { name: '', email: '', note: '' };

  ngOnInit() {
    if (this.auth.user()?.is_demo_owner) this.load();
  }

  load() {
    this.http.get<DemoAccount[]>('/api/demo-accounts').subscribe({
      next: rows => this.accounts.set(rows),
      error: err => this.error.set(err?.error?.error || 'לא ניתן לטעון את משתמשי הדמו'),
    });
  }

  create() {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.http.post<DemoAccount>('/api/demo-accounts', this.form).subscribe({
      next: account => {
        this.busy.set(false);
        this.showCreated(account);
        this.form = { name: '', email: '', note: '' };
        this.load();
      },
      error: err => { this.busy.set(false); this.error.set(err?.error?.error || 'היצירה נכשלה'); },
    });
  }

  renew(a: DemoAccount) {
    this.http.post<DemoAccount>(`/api/demo-accounts/${a.id}/renew`, {}).subscribe({
      next: account => { this.showCreated(account); this.load(); },
      error: err => this.error.set(err?.error?.error || 'החידוש נכשל'),
    });
  }

  expire(a: DemoAccount) {
    if (!confirm(`לסיים עכשיו את ההתנסות של ${a.name}?`)) return;
    this.http.post(`/api/demo-accounts/${a.id}/expire`, {}).subscribe({ next: () => this.load() });
  }

  remove(a: DemoAccount) {
    if (!confirm(`למחוק את משתמש הדמו ${a.name}?`)) return;
    this.http.delete(`/api/demo-accounts/${a.id}`).subscribe({
      next: () => { if (this.created()?.id === a.id) this.created.set(null); this.load(); },
    });
  }

  copy(a: DemoAccount) {
    const text = `כניסה למערכת: ${location.origin}/login\nאימייל: ${a.email}\nסיסמה: ${a.password}\nבתוקף לשבוע, עד ${new Date(a.expires_at).toLocaleDateString('he-IL')}`;
    navigator.clipboard?.writeText(text).then(() => {
      this.copied.set(true);
      setTimeout(() => this.copied.set(false), 2000);
    });
  }

  private showCreated(account: DemoAccount) {
    this.copied.set(false);
    this.created.set(account);
  }
}
