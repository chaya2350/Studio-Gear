import { HttpClient } from '@angular/common/http';
import { Injectable, NgZone, OnDestroy } from '@angular/core';
import { NavigationEnd, Router } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { backgroundLoadingContext } from './loading.interceptor';

const HEARTBEAT_MS = 30_000;
/** אחרי הפסקה ארוכה מזה, פעולה ראשונה נשלחת מיד כדי שהמנהלת תראה "משתמשת" בלי לחכות */
const WAKE_AFTER_IDLE_MS = 60_000;
const TAB_ID_KEY = 'presence-tab-id';
const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart', 'mousemove', 'scroll'] as const;

/**
 * מדווח לשרת שהמערכת פתוחה בלשונית הזו, באיזה מסך, ומתי הייתה פעולה אחרונה
 * (לחיצה / הקלדה / גלילה). השרת מחשב מזה: משתמשת / נמצאת / לא נמצאת.
 */
@Injectable({ providedIn: 'root' })
export class PresenceService implements OnDestroy {
  private running = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private routerSub: Subscription | null = null;
  private lastInteraction = Date.now();
  private readonly tabId = this.loadTabId();

  private readonly onInteraction = () => {
    const now = Date.now();
    const wasIdle = now - this.lastInteraction > WAKE_AFTER_IDLE_MS;
    this.lastInteraction = now;
    if (wasIdle) this.send();
  };
  private readonly onVisibility = () => {
    if (document.visibilityState === 'visible') this.send();
  };
  private readonly onPageHide = () => this.sendLeave();
  private readonly onPageShow = (event: PageTransitionEvent) => {
    // חזרה מ-back/forward cache: הלשונית חיה שוב
    if (event.persisted) this.send();
  };

  constructor(private http: HttpClient, private router: Router, private zone: NgZone) {}

  start(): void {
    if (this.running) return;
    this.running = true;
    this.lastInteraction = Date.now();
    // מאזינים מחוץ ל-Angular כדי שתנועת עכבר לא תפעיל זיהוי שינויים
    this.zone.runOutsideAngular(() => {
      for (const type of INTERACTION_EVENTS) {
        window.addEventListener(type, this.onInteraction, { capture: true, passive: true });
      }
      document.addEventListener('visibilitychange', this.onVisibility);
      window.addEventListener('pagehide', this.onPageHide);
      window.addEventListener('pageshow', this.onPageShow);
      this.timer = setInterval(() => this.send(), HEARTBEAT_MS);
    });
    this.routerSub = this.router.events
      .pipe(filter(event => event instanceof NavigationEnd))
      .subscribe(() => this.send());
    this.send();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    for (const type of INTERACTION_EVENTS) {
      window.removeEventListener(type, this.onInteraction, { capture: true });
    }
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('pageshow', this.onPageShow);
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.routerSub?.unsubscribe();
    this.routerSub = null;
  }

  ngOnDestroy(): void {
    this.stop();
  }

  private send(): void {
    if (!this.running) return;
    const body = {
      tabId: this.tabId,
      page: this.router.url.split(/[?#]/)[0] || '/',
      idleMs: Math.max(0, Date.now() - this.lastInteraction),
    };
    this.http.post('/api/presence/heartbeat', body, { context: backgroundLoadingContext() })
      .subscribe({ error: () => { /* שגיאת רשת זמנית — הדופק הבא ינסה שוב */ } });
  }

  private sendLeave(): void {
    if (!this.running || typeof navigator.sendBeacon !== 'function') return;
    const blob = new Blob([JSON.stringify({ tabId: this.tabId })], { type: 'application/json' });
    navigator.sendBeacon('/api/presence/leave', blob);
  }

  /** מזהה קבוע ללשונית: נשמר ב-sessionStorage, כך שרענון דף לא נחשב כניסה חדשה */
  private loadTabId(): string {
    try {
      const saved = sessionStorage.getItem(TAB_ID_KEY);
      if (saved && /^[A-Za-z0-9_-]{8,64}$/.test(saved)) return saved;
      const created = this.randomId();
      sessionStorage.setItem(TAB_ID_KEY, created);
      return created;
    } catch {
      return this.randomId();
    }
  }

  private randomId(): string {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    return `tab-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  }
}
