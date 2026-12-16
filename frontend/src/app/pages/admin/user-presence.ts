import { Component, OnDestroy, OnInit, computed, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { backgroundLoadingContext } from '../../services/loading.interceptor';
import {
  ACTIVITY_ICONS, PRESENCE_HINTS, PRESENCE_LABELS, PresenceStatus,
  israelToday, lastSeenText, relativeTime, timeRange,
} from './presence-format';

interface PresenceUser {
  id: number;
  name: string;
  email: string;
  role_name?: string | null;
  status: PresenceStatus;
  current_page: string | null;
  last_interaction_at: string | null;
  last_seen_at: string | null;
  active_today: boolean;
}

interface ActivityItem {
  kind: string;
  label: string;
  at: string;
  until: string;
  count: number;
}

interface DayActivity {
  date: string;
  first_at: string | null;
  last_at: string | null;
  pages_viewed: number;
  actions: number;
  items: ActivityItem[];
}

const REFRESH_MS = 30_000;

@Component({
  selector: 'app-user-presence',
  standalone: true,
  imports: [CommonModule],
  template: `
<div class="card admin-card">
  <div class="presence-head">
    <div>
      <div class="section-title">מי במערכת עכשיו</div>
      <p class="user-help">מתעדכן אוטומטית כל 30 שניות · לחיצה על שם מציגה את הפעילות שלה</p>
    </div>
    <div class="presence-counts" aria-live="polite">
      <span class="count-chip active"><i class="dot"></i>{{ counts().active }} משתמשות</span>
      <span class="count-chip online"><i class="dot"></i>{{ counts().online }} נמצאות</span>
      <span class="count-chip offline"><i class="dot"></i>{{ counts().offline }} לא נמצאות</span>
    </div>
  </div>

  <div *ngIf="error()" class="alert alert-error" role="alert">{{ error() }}</div>
  <div *ngIf="loading() && !users().length" class="presence-empty" role="status">
    <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
  </div>

  <div class="presence-list">
    <div *ngFor="let u of users(); trackBy: trackById" class="presence-item" [class.open]="selectedId() === u.id">
      <button type="button" class="presence-row" (click)="toggle(u)" [attr.aria-expanded]="selectedId() === u.id">
        <span class="status-dot" [ngClass]="u.status" [title]="hints[u.status]" aria-hidden="true"></span>
        <span class="presence-name">
          <strong>{{ u.name }}</strong>
          <small *ngIf="u.role_name">{{ u.role_name }}</small>
        </span>
        <span class="status-label" [ngClass]="u.status">{{ labels[u.status] }}</span>
        <span class="presence-detail">
          <ng-container *ngIf="u.status !== 'offline'">
            <span *ngIf="u.current_page">📍 {{ u.current_page }}</span>
            <span *ngIf="u.last_interaction_at" class="muted"> · פעולה אחרונה {{ relative(u.last_interaction_at) }}</span>
          </ng-container>
          <span *ngIf="u.status === 'offline'" class="muted">נראתה לאחרונה: {{ lastSeen(u.last_seen_at) }}</span>
        </span>
        <span class="today-badge" [class.yes]="u.active_today">{{ u.active_today ? 'פעילה היום' : 'לא נכנסה היום' }}</span>
        <span class="chevron" aria-hidden="true">{{ selectedId() === u.id ? '▴' : '▾' }}</span>
      </button>

      <div *ngIf="selectedId() === u.id" class="activity-panel">
        <div class="activity-toolbar">
          <label>
            תאריך
            <input type="date" [value]="selectedDate()" [max]="today()" (change)="changeDate($any($event.target).value)">
          </label>
          <button *ngIf="selectedDate() !== today()" type="button" class="btn btn-secondary btn-sm" (click)="changeDate(today())">היום</button>
        </div>

        <div *ngIf="activityLoading() && !activity()" class="presence-empty" role="status">
          <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        </div>
        <div *ngIf="activityError()" class="alert alert-error" role="alert">{{ activityError() }}</div>

        <ng-container *ngIf="activity() as day">
          <div *ngIf="!day.items.length" class="presence-empty">
            {{ day.date === today() ? 'לא הייתה פעילות היום' : 'לא הייתה פעילות ביום זה' }}
          </div>
          <ng-container *ngIf="day.items.length">
            <div class="activity-summary">
              <span>🕘 {{ time(day.first_at!, day.last_at!) }}</span>
              <span>👁 {{ day.pages_viewed }} צפיות במסכים</span>
              <span>✏️ {{ day.actions }} פעולות</span>
            </div>
            <ol class="activity-list">
              <li *ngFor="let item of day.items" [ngClass]="item.kind">
                <span class="activity-time">{{ time(item.at, item.until) }}</span>
                <span class="activity-icon" aria-hidden="true">{{ icons[item.kind] || '•' }}</span>
                <span class="activity-label">{{ item.label }}</span>
                <span *ngIf="item.count > 1" class="activity-count">×{{ item.count }}</span>
              </li>
            </ol>
          </ng-container>
        </ng-container>
      </div>
    </div>
  </div>
</div>
  `,
  styles: [`
    .presence-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .presence-counts { display: flex; gap: 6px; flex-wrap: wrap; }
    .count-chip {
      display: inline-flex; align-items: center; gap: 6px; font-size: 0.78rem; font-weight: 700;
      padding: 4px 10px; border-radius: 999px; background: var(--surface-2); border: 1px solid var(--border);
      .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; }
      &.active .dot { background: var(--success); }
      &.online .dot { background: var(--warning); }
      &.offline .dot { background: var(--text-muted); opacity: 0.5; }
    }
    .presence-empty { text-align: center; color: var(--text-muted); padding: 16px 0; font-size: 0.88rem; }
    .presence-list { display: flex; flex-direction: column; gap: 6px; }
    .presence-item { border: 1px solid var(--border); border-radius: var(--radius-sm); background: var(--surface); }
    .presence-item.open { border-color: var(--primary); }
    .presence-row {
      width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px 14px;
      background: none; border: none; font: inherit; color: inherit; cursor: pointer; text-align: right;
      &:hover { background: var(--surface-2); }
    }
    .status-dot {
      width: 12px; height: 12px; border-radius: 50%; flex-shrink: 0;
      &.active { background: var(--success); box-shadow: 0 0 0 3px var(--success-soft); }
      &.online { background: var(--warning); box-shadow: 0 0 0 3px var(--warning-soft); }
      &.offline { background: var(--text-muted); opacity: 0.45; }
    }
    .presence-name { display: flex; flex-direction: column; min-width: 130px; }
    .presence-name small { color: var(--text-muted); font-size: 0.74rem; }
    .status-label {
      font-size: 0.75rem; font-weight: 800; padding: 2px 9px; border-radius: 999px; flex-shrink: 0;
      &.active { background: var(--success-soft); color: var(--success); }
      &.online { background: var(--warning-soft); color: var(--warning); }
      &.offline { background: var(--surface-2); color: var(--text-muted); }
    }
    .presence-detail { flex: 1; min-width: 0; font-size: 0.82rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .muted { color: var(--text-muted); }
    .today-badge {
      font-size: 0.72rem; padding: 2px 8px; border-radius: 999px; flex-shrink: 0;
      background: var(--surface-2); color: var(--text-muted);
      &.yes { background: var(--primary-light); color: var(--primary); font-weight: 700; }
    }
    .chevron { color: var(--text-muted); flex-shrink: 0; }

    .activity-panel { border-top: 1px solid var(--border); padding: 12px 14px; }
    .activity-toolbar { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; font-size: 0.85rem; }
    .activity-toolbar label { display: flex; align-items: center; gap: 8px; }
    .activity-summary { display: flex; gap: 16px; flex-wrap: wrap; font-size: 0.82rem; color: var(--text-muted); margin-bottom: 10px; }
    .activity-list { list-style: none; margin: 0; padding: 0; max-height: 360px; overflow-y: auto; }
    .activity-list li {
      display: flex; align-items: baseline; gap: 10px; padding: 6px 0; font-size: 0.85rem;
      border-bottom: 1px dashed var(--border);
      &:last-child { border-bottom: none; }
      &.action, &.log { font-weight: 600; }
      &.login, &.logout, &.open { color: var(--primary); }
    }
    .activity-time { direction: ltr; font-variant-numeric: tabular-nums; color: var(--text-muted); min-width: 92px; text-align: left; }
    .activity-label { flex: 1; }
    .activity-count { font-size: 0.75rem; color: var(--text-muted); }

    @media (max-width: 700px) {
      .presence-row { flex-wrap: wrap; }
      .presence-detail { flex-basis: 100%; order: 10; white-space: normal; }
    }
  `]
})
export class UserPresenceComponent implements OnInit, OnDestroy {
  readonly labels = PRESENCE_LABELS;
  readonly hints = PRESENCE_HINTS;
  readonly icons = ACTIVITY_ICONS;

  users = signal<PresenceUser[]>([]);
  loading = signal(true);
  error = signal('');

  selectedId = signal<number | null>(null);
  selectedDate = signal(israelToday());
  activity = signal<DayActivity | null>(null);
  activityLoading = signal(false);
  activityError = signal('');

  /** הפרש בין שעון השרת לשעון המחשב, כדי ש"לפני X דקות" יהיה מדויק */
  private clockSkewMs = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private activityRequest = 0;

  counts = computed(() => {
    const result = { active: 0, online: 0, offline: 0 };
    for (const u of this.users()) result[u.status] += 1;
    return result;
  });

  today = () => israelToday(this.serverNow());

  constructor(private http: HttpClient) {}

  ngOnInit(): void {
    this.refresh(false);
    this.timer = setInterval(() => this.refresh(true), REFRESH_MS);
  }

  ngOnDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  trackById = (_: number, u: PresenceUser) => u.id;
  relative = (iso: string | null) => relativeTime(iso, this.serverNow());
  lastSeen = (iso: string | null) => lastSeenText(iso, this.serverNow());
  time = (at: string, until: string) => timeRange(at, until);

  toggle(user: PresenceUser): void {
    if (this.selectedId() === user.id) {
      this.selectedId.set(null);
      this.activity.set(null);
      return;
    }
    this.selectedId.set(user.id);
    this.selectedDate.set(this.today());
    this.activity.set(null);
    this.loadActivity(false);
  }

  changeDate(date: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    this.selectedDate.set(date);
    this.activity.set(null);
    this.loadActivity(false);
  }

  private serverNow(): number {
    return Date.now() + this.clockSkewMs;
  }

  private refresh(background: boolean): void {
    this.http.get<{ now: string; users: PresenceUser[] }>('/api/users/presence', {
      context: background ? backgroundLoadingContext() : undefined,
    }).subscribe({
      next: ({ now, users }) => {
        const serverMs = Date.parse(now);
        if (!Number.isNaN(serverMs)) this.clockSkewMs = serverMs - Date.now();
        this.users.set(users);
        this.loading.set(false);
        this.error.set('');
        // הפעילות של היום נמשכת — מרעננים גם אותה
        if (background && this.selectedId() !== null && this.selectedDate() === this.today()) this.loadActivity(true);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(err?.error?.error || 'לא ניתן לטעון את מצב הנוכחות');
      },
    });
  }

  private loadActivity(background: boolean): void {
    const id = this.selectedId();
    if (id === null) return;
    const date = this.selectedDate();
    const requestId = ++this.activityRequest;
    if (!background) this.activityLoading.set(true);
    this.activityError.set('');
    this.http.get<DayActivity>(`/api/users/${id}/activity?date=${encodeURIComponent(date)}`, {
      context: backgroundLoadingContext(),
    }).subscribe({
      next: (day) => {
        // מתעלמים מתשובה ישנה אם בינתיים נבחרו משתמשת/תאריך אחרים
        if (requestId !== this.activityRequest) return;
        this.activity.set(day);
        this.activityLoading.set(false);
      },
      error: (err) => {
        if (requestId !== this.activityRequest) return;
        this.activityLoading.set(false);
        this.activityError.set(err?.error?.error || 'לא ניתן לטעון את הפעילות');
      },
    });
  }
}
