import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnInit, signal, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from '../../services/auth.service';
import { BrandingService } from '../../services/branding.service';
import { BrandLogoComponent } from '../../components/brand-logo/brand-logo';

interface GoogleCredentialResponse {
  credential: string;
}

interface GoogleIdentityApi {
  accounts: {
    id: {
      initialize(options: { client_id: string; callback: (response: GoogleCredentialResponse) => void }): void;
      renderButton(element: HTMLElement, options: { theme: string; size: string; shape: string; width: number }): void;
    };
  };
}

declare global {
  interface Window {
    google?: GoogleIdentityApi;
  }
}

let googleScriptLoad: Promise<void> | null = null;

function loadGoogleIdentityScript(): Promise<void> {
  if (window.google) return Promise.resolve();
  if (!googleScriptLoad) {
    googleScriptLoad = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        googleScriptLoad = null;
        reject(new Error('Google sign-in script failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return googleScriptLoad;
}

@Component({
selector: 'app-login',
imports: [CommonModule, FormsModule, BrandLogoComponent],
template: `
<section class="login-card">
<div class="login-form-panel">
<app-brand-logo class="login-product" [size]="44" />
<h1>כניסה למערכת</h1>
<p>{{ loginGreeting }}</p>
<div *ngIf="brand.branding().loginHint as hint" class="login-hint">{{ hint }}</div>
<form (ngSubmit)="submit()">
<div class="form-group">
<label for="email">אימייל</label>
<input
id="email"
name="email"
type="email"
[(ngModel)]="email"
autocomplete="username"
required
/>
</div>
<div class="form-group">
<label for="password">סיסמה</label>
<div class="password-wrap">
<input
id="password"
name="password"
[type]="showPassword ? 'text' : 'password'"
[(ngModel)]="password"
autocomplete="current-password"
required
/>
<button type="button" class="eye-btn" (click)="showPassword=!showPassword" [attr.aria-label]="showPassword ? 'הסתר סיסמה' : 'הצג סיסמה'">
  <svg *ngIf="!showPassword" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.7"/></svg>
  <svg *ngIf="showPassword" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="m3 3 18 18M10.6 6.2A10.8 10.8 0 0 1 12 6c6.1 0 9.5 6 9.5 6a15.4 15.4 0 0 1-3.1 3.7M6.2 6.7C3.8 8.2 2.5 12 2.5 12s3.4 6 9.5 6c1.2 0 2.3-.3 3.3-.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>
</button>
</div>
</div>
<label class="remember"><input type="checkbox" name="remember" [(ngModel)]="remember"> זכור אותי במכשיר זה</label>
<div *ngIf="error()" class="alert alert-error" role="alert"> {{ error() }}</div>
<button class="btn btn-primary" type="submit" [disabled]="loading()" [attr.aria-label]="loading() ? 'מתחברת' : 'התחברות'">
  <span *ngIf="loading()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
  <ng-container *ngIf="!loading()">התחברות</ng-container>
</button>
</form>
<div class="google-login" [hidden]="!googleClientId()">
<div class="login-divider"><span>או</span></div>
<div #googleButton class="google-button"></div>
<div *ngIf="googleError()" class="alert alert-error" role="alert">{{ googleError() }}</div>
</div>
<p *ngIf="googleUnavailable()" class="google-config-note">{{ googleUnavailable() }}</p>
</div>
<aside class="login-side" aria-hidden="true">
<div class="side-text">הכול מסודר<br />בקליק אחד</div>
<app-brand-logo class="side-mark" [size]="230" [iconOnly]="true" [onDark]="true" />
<div class="side-seminar">
<img src="/logo.png" alt="" />
<span>{{ brand.shortName() }}</span>
</div>
</aside>
</section>
`,
styles: [
`
.login-hint {
  white-space: pre-line;
  margin: 0 0 1rem;
  padding: 0.6rem 0.8rem;
  border-radius: 10px;
  background: var(--primary-light, #eef4fb);
  color: var(--text, #1f2937);
  font-size: 0.85rem;
  text-align: center;
}
:host {
min-height: calc(100vh - 120px);
display: grid;
place-items: center;
padding: 24px;
}
.login-card {
width: min(100%, 880px);
display: grid;
grid-template-columns: 1fr 1fr;
background: var(--surface);
border: 1px solid var(--border);
border-radius: 24px;
box-shadow: var(--shadow-lg);
overflow: hidden;
}
.login-form-panel {
padding: 40px 40px 32px;
}
.login-product {
display: flex;
margin-bottom: 28px;
}
h1 {
font-size: 1.6rem;
font-weight: 800;
margin-bottom: 6px;
}
h1 + p {
color: var(--text-muted);
font-size: 0.9rem;
margin-bottom: 24px;
}
.login-side {
position: relative;
overflow: hidden;
background: var(--grad-primary);
color: #fff;
padding: 40px 36px;
display: flex;
flex-direction: column;
min-height: 520px;
}
.login-side::before {
content: '';
position: absolute;
inset: auto auto -120px -120px;
width: 360px;
height: 360px;
border-radius: 50%;
background: rgba(255,255,255,0.08);
}
.side-text {
position: relative;
font-size: 2rem;
font-weight: 900;
line-height: 1.2;
}
.side-mark {
position: absolute;
left: -30px;
bottom: 60px;
opacity: 0.95;
}
.side-seminar {
position: relative;
margin-top: auto;
align-self: flex-start;
display: flex;
align-items: center;
gap: 10px;
padding: 8px 14px 8px 8px;
border-radius: 14px;
background: rgba(255,255,255,0.16);
font-weight: 700;
font-size: 0.9rem;
}
.side-seminar img {
height: 36px;
width: auto;
padding: 3px;
border-radius: 10px;
background: #fff;
}
@media (max-width: 760px) {
.login-card { grid-template-columns: 1fr; width: min(100%, 440px); }
.login-side { display: none; }
.login-form-panel { padding: 32px 24px; }
}
.form-group {
margin-bottom: 14px;
}
.password-wrap {
  position: relative; display: flex; align-items: center;
  input { width: 100%; padding-right: 12px; padding-left: 46px; }
}
.eye-btn {
  position: absolute; left: 6px; top: 50%; transform: translateY(-50%);
  width: 36px; height: 36px; margin: 0;
  background: none; border: none; cursor: pointer; color: var(--text-muted); padding: 0;
  display: flex; align-items: center; justify-content: center;
  &:hover { color: var(--primary); }
}
.remember { display: flex; align-items: center; gap: 8px; margin: 14px 0; color: var(--text-muted); font-size: .9rem; }
.remember input { width: auto; accent-color: var(--primary); }
button {
width: 100%;
margin-top: 6px;
justify-content: center;
}
.google-login { margin-top: 14px; }
.login-divider { display: flex; align-items: center; gap: 12px; color: var(--text-muted); font-size: .82rem; }
.login-divider::before, .login-divider::after { content: ''; height: 1px; flex: 1; background: var(--border); }
.google-button { display: flex; justify-content: center; margin-top: 14px; min-height: 40px; }
.google-login .alert { margin-top: 10px; }
.google-config-note { margin: 14px 0 0; color: var(--text-muted); font-size: .78rem; }
`,
],
})
export class LoginComponent implements OnInit {
  protected readonly brand = inject(BrandingService);
@ViewChild('googleButton', { static: true }) googleButton!: ElementRef<HTMLDivElement>;
email = '';
password = '';
showPassword = false;
remember = false;
loading = signal(false);
error = signal('');
googleError = signal('');
googleClientId = signal('');
googleUnavailable = signal('');

/** ברכת כניסה קטנה — מתחלפת לפי שעת היום */
readonly loginGreeting = (() => {
  const h = new Date().getHours();
  if (h < 6) return 'לילה טוב — נעים לראותך שוב.';
  if (h < 12) return 'בוקר טוב — התחברי עם פרטי החשבון שקיבלת ממנהלת המערכת.';
  if (h < 17) return 'צהריים טובים — התחברי עם פרטי החשבון שקיבלת ממנהלת המערכת.';
  if (h < 21) return 'ערב טוב — התחברי עם פרטי החשבון שקיבלת ממנהלת המערכת.';
  return 'ערב טוב — נעים לראותך שוב.';
})();

constructor(
private auth: AuthService,
private route: ActivatedRoute,
private router: Router,
) {}

ngOnInit() {
// פרטי כניסה ממולאים מראש, אם הסמינר מגדיר כאלה (למשל בדמו)
const prefill = this.brand.branding().loginPrefill;
if (prefill && !this.email) { this.email = prefill.email; this.password = prefill.password; }
this.auth.getGoogleAuthConfiguration().subscribe({
next: config => {
const clientId = config.clientId;
if (!config.enabled || !clientId) {
this.googleUnavailable.set('כניסה עם Google עדיין לא הוגדרה במערכת.');
return;
}
this.googleClientId.set(clientId);
void loadGoogleIdentityScript().then(() => {
if (!window.google) throw new Error('Google Identity Services is unavailable');
window.google.accounts.id.initialize({
client_id: clientId,
callback: response => this.submitGoogleCredential(response.credential),
});
window.google.accounts.id.renderButton(this.googleButton.nativeElement, {
theme: 'outline',
size: 'large',
shape: 'rectangular',
width: Math.min(this.googleButton.nativeElement.clientWidth || 320, 360),
});
}).catch(error => {
console.error('Could not initialize Google sign-in:', error);
this.googleError.set('לא ניתן לטעון כניסה עם Google כרגע. אפשר להתחבר עם אימייל וסיסמה.');
});
},
error: error => {
console.error('Could not load Google sign-in configuration:', error);
this.googleUnavailable.set('לא ניתן לטעון כרגע את אפשרות הכניסה עם Google.');
},
});
}

submit() {
if (this.loading()) return;
this.loading.set(true);
this.error.set('');
this.auth.login(this.email.trim(), this.password, this.remember).subscribe({
next: () => this.navigateAfterLogin(),
error: (error) => {
this.error.set(error.error?.error || 'לא ניתן להתחבר כרגע. נסי שוב.');
this.loading.set(false);
},
});
}

private submitGoogleCredential(credential: string) {
if (this.loading()) return;
this.loading.set(true);
this.googleError.set('');
this.auth.loginWithGoogle(credential, this.remember).subscribe({
next: () => this.navigateAfterLogin(),
error: error => {
this.googleError.set(error.error?.error || 'לא ניתן להתחבר עם Google כרגע. נסי שוב.');
this.loading.set(false);
},
});
}

private navigateAfterLogin() {
const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl') || '/';
const destination = returnUrl.startsWith('/') && !returnUrl.startsWith('//') ? returnUrl : '/';
this.router.navigateByUrl(destination);
}
}
