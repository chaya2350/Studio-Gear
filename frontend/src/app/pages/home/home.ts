import { Component, OnInit, OnDestroy, signal, computed } from '@angular/core';
import { formatHebrewDate, todayLocalDate } from '../../hebrew-date';

interface BirthdayStudent {
  id_number: string;
  name: string;
  year?: string;
  parallel?: string;
}
import { RouterLink } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { CommonModule } from '@angular/common';
import { AuthService } from '../../services/auth.service';
import { ApiService, CalendarEvent } from '../../services/api.service';

interface Task {
  id: number;
  title: string;
  due_date: string;
  completed: boolean;
  completed_at?: string;
}

interface OnlineUser {
  id: number;
  name: string;
  role_name: string;
  status: 'active' | 'idle' | 'offline';
}

interface DashboardStats {
  attendancePercent?: number | null;
  attendanceSessions?: number;
  lessonsThisWeek?: number;
  unreadMessages?: number;
  totalStudents?: number;
}

type DashboardWidgetKey = 'tasks' | 'events' | 'classes';

@Component({
  selector: 'app-home',
  imports: [RouterLink, CommonModule],
  template: `
<div class="page">

  <!-- ══════════  WELCOME TOAST  ══════════ -->
  <div class="welcome-toast" [class.welcome-toast--visible]="toastVisible()" aria-live="polite">
    <span class="welcome-toast-wave">👋</span>
    שלום {{ firstName() }}! ברוכה הבאה 🌸
  </div>

  <!-- ══════════════  HERO  ══════════════ -->
  <section class="hero">
    <div class="hero-bg-lines" aria-hidden="true">
      <span></span><span></span><span></span><span></span>
    </div>

    <div class="hero-content">
      @if (birthdays().length > 0) {
      <div class="birthday-banner" role="status">
        מזל טוב ל{{ birthdays()[0].name }}{{ birthdays().length > 1 ? ' ול' + birthdays().slice(1).map(b => b.name).join(', ') : '' }} — חוגגת היום יום הולדת
      </div>
    }
    <div class="hero-left">
        <p class="hero-eyebrow">{{ todayLabel }} · {{ hebrewToday }}</p>
        <h1 class="hero-heading">
          שלום,&nbsp;<em>{{ auth.user()?.name || '' }}</em>
        </h1>
        <p class="hero-sub">{{ greetingSub }}</p>
      </div>

      <div class="hero-video-wrap" aria-hidden="true">
        <img class="hero-symbol" src="/brand/symbol-light-background.svg" alt="סמל סמינר בClick" />
      </div>

      <div class="hero-metrics">
        <a *ngIf="auth.hasPermission('attendance')" routerLink="/attendance/scan" class="metric" [class.metric--warn]="(stats()?.attendancePercent ?? 100) < 80">
          <span class="metric-number">{{ displayedStats().attendancePercent !== null ? displayedStats().attendancePercent + '%' : '—' }}</span>
          <span class="metric-label">נוכחות השבוע</span>
          <span class="metric-line"></span>
        </a>
        <a *ngIf="auth.hasPermission('schedule')" routerLink="/schedule" class="metric">
          <span class="metric-number">{{ displayedStats().lessonsThisWeek ?? '—' }}</span>
          <span class="metric-label">שיעורים השבוע</span>
          <span class="metric-line"></span>
        </a>
        <a *ngIf="auth.hasPermission('messages')" routerLink="/messages" class="metric" [class.metric--info]="(stats()?.unreadMessages ?? 0) > 0">
          <span class="metric-number">{{ displayedStats().unreadMessages ?? '—' }}</span>
          <span class="metric-label">הודעות חדשות</span>
          <span class="metric-line"></span>
        </a>
        <a *ngIf="auth.hasPermission('students')" routerLink="/students" class="metric">
          <span class="metric-number">{{ displayedStats().totalStudents ?? '—' }}</span>
          <span class="metric-label">תלמידות</span>
          <span class="metric-line"></span>
        </a>
      </div>
    </div>
  </section>

  <div class="dashboard-tools">
    <button type="button" class="dashboard-customize-btn" (click)="customizeOpen.update(open => !open)"
            [attr.aria-expanded]="customizeOpen()" aria-controls="dashboard-customizer">
      <span aria-hidden="true">✦</span> התאמת לוח הבית
    </button>
  </div>
  <section *ngIf="customizeOpen()" id="dashboard-customizer" class="dashboard-customizer" aria-label="התאמת לוח הבית">
    <div class="customizer-heading">
      <div><strong>הלוח שלך</strong><small>בחרי כרטיסים וסדרי אותם כרצונך</small></div>
      <button type="button" class="customizer-reset" (click)="resetDashboard()">איפוס</button>
    </div>
    <div class="customizer-widgets">
      <div *ngFor="let widget of dashboardWidgets" class="customizer-widget">
        <label><input type="checkbox" [checked]="widgetVisible(widget.key)"
                      (change)="setWidgetVisible(widget.key, $any($event.target).checked)">{{ widget.label }}</label>
        <div class="customizer-order">
          <button type="button" (click)="moveWidget(widget.key, -1)" [disabled]="widgetOrder(widget.key) === 0"
                  [attr.aria-label]="'הזזת ' + widget.label + ' למעלה'">↑</button>
          <button type="button" (click)="moveWidget(widget.key, 1)"
                  [disabled]="widgetOrder(widget.key) === dashboardWidgets.length - 1"
                  [attr.aria-label]="'הזזת ' + widget.label + ' למטה'">↓</button>
        </div>
      </div>
    </div>
  </section>

  <!-- ══════════════  BODY  ══════════════ -->
  <div class="body-grid">

    <!-- ── LEFT: live panels ── -->
    <div class="panels-stack">

      <!-- Tasks -->
      <article *ngIf="widgetVisible('tasks') && auth.hasPermission('messages')" class="card card--tasks"
               [style.order]="widgetOrder('tasks')">
        <header class="card-header">
          <span class="card-eyebrow">היום</span>
          <h2 class="card-title">משימות</h2>
          <a routerLink="/calendar/personal" class="card-cta">
            כל המשימות
            <svg viewBox="0 0 16 16" fill="none"><path d="M10 8H6m4 0-2.5-2.5M10 8l-2.5 2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </a>
        </header>

        <p class="day-verse">{{ dayVerse }}</p>
        <div class="card-body">
          @if (tasksLoading()) {
            <div class="shimmer-stack">
              <div class="shimmer w-full"></div>
              <div class="shimmer w-3q"></div>
              <div class="shimmer w-full"></div>
            </div>
          } @else if (todayTasks().length === 0) {
            <div class="nil-state">
              <div class="nil-rule"></div>
              <p>{{ emptyTasksPhrase }}</p>
            </div>
          } @else {
            <ul class="task-list">
              @for (task of todayTasks(); track task.id) {
                <li class="task" [class.task--done]="task.completed">
                  <button class="task-check" (click)="toggleTask(task)" [attr.aria-pressed]="task.completed">
                    <svg viewBox="0 0 14 14" fill="none">
                      <circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.5"/>
                      @if (task.completed) {
                        <path d="M4 7l2 2 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                      }
                    </svg>
                  </button>
                  <span>{{ task.title }}</span>
                  @if (task === lastCompletedTask()) {
                    <span class="confetti" aria-hidden="true">
                      <i></i><i></i><i></i><i></i><i></i><i></i>
                    </span>
                  }
                </li>
              }
            </ul>
          }
        </div>

        @if (upcomingTasks().length > 0) {
          <footer class="card-footer">
            <p class="footer-eyebrow">בקרוב · {{ upcomingTasks().length }}</p>
            @for (t of upcomingTasks().slice(0, 3); track t.id) {
              <div class="footer-row">
                <span class="footer-date">{{ formatDate(t.due_date) }}</span>
                <span class="footer-text">{{ t.title }}</span>
              </div>
            }
          </footer>
        }
      </article>

      <!-- Events -->
      <article *ngIf="widgetVisible('events') && auth.hasPermission('calendar')" class="card card--events"
               [style.order]="widgetOrder('events')">
        <header class="card-header">
          <span class="card-eyebrow">לוח שנה</span>
          <h2 class="card-title">אירועים היום</h2>
          <a routerLink="/calendar/personal" class="card-cta">
            לוח מלא
            <svg viewBox="0 0 16 16" fill="none"><path d="M10 8H6m4 0-2.5-2.5M10 8l-2.5 2.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          </a>
        </header>

        <div class="card-body">
          @if (eventsLoading()) {
            <div class="shimmer-stack">
              <div class="shimmer w-3q"></div>
              <div class="shimmer w-full"></div>
            </div>
          } @else if (todayEvents().length === 0) {
            <div class="nil-state">
              <div class="nil-rule"></div>
              <p>אין אירועים מתוכננים להיום</p>
            </div>
          } @else {
            <ul class="event-list">
              @for (ev of todayEvents(); track ev.id) {
                <li class="event">
                  <div class="event-stripe"></div>
                  <div>
                    <p class="event-name">{{ ev.title }}</p>
                    @if (ev.category) {
                      <span class="event-chip">{{ ev.category }}</span>
                    }
                  </div>
                </li>
              }
            </ul>
          }
        </div>

        @if (upcomingEvents().length > 0) {
          <footer class="card-footer">
            <p class="footer-eyebrow">קרובים</p>
            @for (ev of upcomingEvents().slice(0, 3); track ev.id) {
              <div class="footer-row">
                <span class="footer-date">{{ formatDate(ev.event_date) }}</span>
                <span class="footer-text">{{ ev.title }}</span>
                <span class="footer-countdown" [class.footer-countdown--soon]="daysUntil(ev.event_date) <= 3">בעוד {{ daysUntil(ev.event_date) }} ימים</span>
              </div>
            }
          </footer>
        }
      </article>

      <article *ngIf="widgetVisible('classes') && auth.hasPermission('students')" class="card class-overview-card"
               [style.order]="widgetOrder('classes')">
        <header class="card-header">
          <span class="card-eyebrow">תלמידות</span>
          <h2 class="card-title">תמונת מצב כיתתית</h2>
          <a routerLink="/students-table" class="card-cta">לכל התלמידות</a>
        </header>
        <div *ngIf="classesLoading()" class="shimmer-stack">
          <div class="shimmer w-full"></div><div class="shimmer w-3q"></div>
        </div>
        <div *ngIf="!classesLoading() && !classCounts().length" class="nil-state"><p>אין נתוני כיתות להצגה</p></div>
        <ul *ngIf="!classesLoading() && classCounts().length" class="class-count-list">
          <li *ngFor="let group of classCounts()">
            <a routerLink="/students-table">{{ group.label }}</a>
            <span class="class-count-track"><span [style.width.%]="classCountPercent(group.count)"></span></span>
            <strong>{{ group.count }}</strong>
          </li>
        </ul>
      </article>

      <!-- Online users -->
      <article class="card card--online">
        <header class="card-header">
          <span class="card-eyebrow">סטטוס</span>
          <h2 class="card-title">משתמשות במערכת</h2>
        </header>
        <div class="card-body online-list">
          @if (!onlineUsers().length) {
            <div class="nil-state"><div class="nil-rule"></div><p>אין נתונים</p></div>
          } @else {
            @for (u of onlineUsers(); track u.id) {
              <div class="online-row">
                <span class="online-dot" [class.dot-active]="u.status === 'active'" [class.dot-idle]="u.status === 'idle'" [class.dot-offline]="u.status === 'offline'"></span>
                <span class="online-name">{{ u.name }}</span>
                <span class="online-role">{{ u.role_name }}</span>
                <span class="online-status" [class.status-active]="u.status === 'active'" [class.status-idle]="u.status === 'idle'" [class.status-offline]="u.status === 'offline'">
                  {{ u.status === 'active' ? 'פעילה' : u.status === 'idle' ? 'רדומה' : 'לא מחוברת' }}
                </span>
              </div>
            }
          }
        </div>
      </article>

    </div>

    <!-- ── RIGHT: nav ── -->
    <nav class="nav-panel" aria-label="ניווט מהיר">
      <p class="nav-eyebrow">ניווט מהיר</p>
      <div class="nav-grid">
        @for (mod of modules; track mod.link) {
          @if (auth.hasPermission(mod.permission)) {
          <a [routerLink]="mod.link" class="nav-item" [class.nav-item--attendance]="mod.group === 'attendance'">
            <div class="nav-item-inner">
              <span class="nav-title">{{ mod.title }}</span>
              <span class="nav-desc">{{ mod.desc }}</span>
            </div>
            @if (mod.badge > 0) {
              <span class="nav-badge">{{ mod.badge }}</span>
            }
            <svg class="nav-arrow" viewBox="0 0 20 20" fill="none">
              <path d="M12.5 10H7.5m5 0L10 7.5m2.5 2.5L10 12.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
          </a>
          }
        }
      </div>
    </nav>

  </div>
</div>
  `,
  styles: [`
    :host { display: block; }

    /* ── tokens ───────────────────────────────────────────── */
    /* uses global vars: --primary, --grad-primary, etc.      */

    /* ══════════════════════════════════════════════════════
       PAGE SHELL
    ══════════════════════════════════════════════════════ */
    .page {
      min-height: calc(100vh - 66px);
      display: flex;
      flex-direction: column;
    }

    /* ── welcome toast ── */
    .welcome-toast {
      position: fixed;
      bottom: 28px;
      left: 50%;
      transform: translateX(-50%) translateY(80px);
      opacity: 0;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 11px 22px;
      font-size: 0.88rem;
      font-weight: 700;
      color: var(--text);
      box-shadow: var(--shadow-lg);
      white-space: nowrap;
      pointer-events: none;
      z-index: 9999;
      transition: opacity 0.4s ease, transform 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .welcome-toast--visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
    .welcome-toast-wave {
      display: inline-block;
      animation: wave 1.5s ease-in-out 0.5s 2;
      transform-origin: 70% 70%;
    }
    @keyframes wave {
      0%, 100% { transform: rotate(0deg); }
      20%       { transform: rotate(-15deg); }
      40%       { transform: rotate(14deg); }
      60%       { transform: rotate(-8deg); }
      80%       { transform: rotate(10deg); }
    }

    /* ══════════════════════════════════════════════════════
       HERO
    ══════════════════════════════════════════════════════ */
    .hero {
      background: var(--brand-hero, var(--grad-primary));
      border-radius: var(--radius-hero, 28px);
      position: relative;
      overflow: hidden;
    }
    /* סמל לבן גדול, חתוך בקצה הימני, בשקיפות נמוכה (מדריך המותג) */
    .hero::before {
      content: '';
      position: absolute;
      top: -60px;
      inset-inline-start: -120px;
      width: 460px;
      height: 460px;
      background: url('/brand/symbol-one-color-white.svg') no-repeat center / contain;
      opacity: 0.12;
      pointer-events: none;
    }

    /* animated ruled lines for texture */
    .hero-bg-lines {
      position: absolute;
      inset: 0;
      display: flex;
      justify-content: space-around;
      pointer-events: none;
      span {
        display: block;
        width: 1px;
        height: 100%;
        background: rgba(255,255,255,0.06);
        transform-origin: top center;
        animation: line-grow 1s ease both;
        @for $i from 1 through 4 {
          &:nth-child(#{$i}) { animation-delay: #{($i - 1) * 60}ms; }
        }
      }
    }
    @keyframes line-grow {
      from { transform: scaleY(0); opacity: 0; }
      to   { transform: scaleY(1); opacity: 1; }
    }

    .hero-content {
      width: 100%;
      padding: 44px 44px 40px;
      display: flex;
      align-items: center;
      gap: 48px;
    }

    /* birthday banner — small greeting pinned at top of hero */
    .birthday-banner {
      position: absolute;
      top: 0;
      right: 0;
      left: 0;
      padding: 10px 44px;
      background: rgba(255,255,255,0.12);
      color: rgba(255,255,255,0.9);
      font-size: 0.8rem;
      font-weight: 700;
      letter-spacing: 0.3px;
      backdrop-filter: blur(4px);
    }

    /* verse line above the tasks card */
    .day-verse {
      padding: 0 24px 10px;
      font-size: 0.78rem;
      font-weight: 600;
      color: var(--primary);
      opacity: 0.75;
    }

    /* tiny countdown chip next to upcoming events */
    .footer-countdown {
      font-size: 0.68rem;
      font-weight: 700;
      color: var(--text-light);
      flex-shrink: 0;
      white-space: nowrap;
      transition: color 0.2s;
    }
    .footer-countdown--soon { color: var(--primary); }

    /* confetti burst when a task is completed */
    .task { position: relative; overflow: visible; }
    .confetti {
      pointer-events: none;
      position: absolute;
      inset-inline-end: 12px;
      top: 50%;
    }
    .confetti i {
      position: absolute;
      width: 5px;
      height: 9px;
      border-radius: 1.5px;
      background: var(--primary);
      opacity: 0;
      animation: confetti-burst 0.7s ease-out forwards;
    }
    .confetti i:nth-child(1) { background: var(--primary); }
    .confetti i:nth-child(2) { background: var(--success, #22c55e); animation-delay: 40ms; }
    .confetti i:nth-child(3) { background: var(--primary-light, var(--primary)); animation-delay: 80ms; }
    .confetti i:nth-child(4) { background: #fbbf24; animation-delay: 120ms; }
    .confetti i:nth-child(5) { background: var(--primary); animation-delay: 160ms; }
    .confetti i:nth-child(6) { background: var(--success, #22c55e); animation-delay: 200ms; }
    .confetti i:nth-child(odd)  { --dx: 22px;  --dy: -26px; }
    .confetti i:nth-child(even) { --dx: -18px; --dy: -34px; }
    @keyframes confetti-burst {
      0%   { opacity: 1; transform: translate(0, 0) rotate(0deg); }
      100% { opacity: 0; transform: translate(var(--dx), var(--dy)) rotate(160deg); }
    }

    .hero-left { flex-shrink: 0; }

    /* סרטון הברכה גדול וקריא, משתלב כאיור לצד הכותרת. */
    .hero-video-wrap {
      flex-shrink: 0;
      order: -1;
      width: 188px;
      height: 188px;
      border-radius: 50%;
      aspect-ratio: 1 / 1;
      overflow: visible;
      line-height: 0;
      background: none;
    }
    .hero-symbol {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
      animation: hero-symbol-float 5s ease-in-out 1s infinite;
    }
    @keyframes hero-symbol-float { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-4px); } }
    @media (prefers-reduced-motion: reduce) { .hero-symbol { animation: none; } }

    .hero-eyebrow {
      font-size: 0.7rem;
      font-weight: 700;
      letter-spacing: 1.8px;
      text-transform: uppercase;
      color: rgba(255,255,255,0.5);
      margin-bottom: 8px;
    }

    .hero-heading {
      font-size: 2.4rem;
      font-weight: 900;
      color: #fff;
      letter-spacing: -1px;
      line-height: 1.1;
      margin-bottom: 10px;
      em { font-style: normal; opacity: 0.75; }
    }

    .hero-sub {
      font-size: 0.82rem;
      color: rgba(255,255,255,0.48);
      font-weight: 500;
      letter-spacing: 0.2px;
    }

    /* ── metrics row ── */
    .hero-metrics {
      flex: 1;
      display: flex;
      justify-content: flex-end;
      gap: 2px;
    }

    .metric {
      flex: 1;
      max-width: 160px;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 16px 20px 20px;
      text-decoration: none;
      cursor: pointer;
      position: relative;
      transition: background 0.18s;
      border-radius: var(--radius-sm);

      &:hover { background: rgba(255,255,255,0.08); }

      &--warn .metric-number { color: #fde68a; }
      &--info .metric-number { color: #bae6fd; }
    }

    .metric-number {
      font-size: 2.6rem;
      font-weight: 900;
      color: rgba(255,255,255,0.95);
      letter-spacing: -2px;
      line-height: 1;
      font-variant-numeric: tabular-nums;
      transition: color 0.2s;
    }

    .metric-label {
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.8px;
      text-transform: uppercase;
      color: rgba(255,255,255,0.45);
      margin-top: 5px;
      text-align: center;
    }

    .metric-line {
      position: absolute;
      bottom: 0;
      left: 50%;
      translate: -50% 0;
      width: 0;
      height: 2px;
      background: rgba(255,255,255,0.5);
      border-radius: 2px;
      transition: width 0.2s;
    }
    .metric:hover .metric-line { width: 40%; }

    /* ══════════════════════════════════════════════════════
       BODY GRID
    ══════════════════════════════════════════════════════ */
    .body-grid {
      flex: 1;
      display: grid;
      grid-template-columns: 420px 1fr;
      gap: 28px;
      width: 100%;
      padding: 36px 44px 56px;
      align-items: start;
    }

    .panels-stack {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .dashboard-tools { display:flex; justify-content:flex-end; padding:12px 44px 0; }
    .dashboard-customize-btn,.customizer-reset {
      border:1px solid var(--border); border-radius:999px; background:var(--surface); color:var(--primary);
      padding:8px 14px; font:inherit; font-size:.8rem; font-weight:700; cursor:pointer;
    }
    .dashboard-customize-btn:hover,.customizer-reset:hover { border-color:var(--primary); background:var(--primary-light); }
    .dashboard-customizer {
      margin:8px 44px 0; padding:16px 18px; border:1px solid var(--border); border-radius:var(--radius);
      background:var(--surface); box-shadow:var(--shadow-sm);
    }
    .customizer-heading,.customizer-widget { display:flex; align-items:center; justify-content:space-between; gap:12px; }
    .customizer-heading strong,.customizer-heading small { display:block; }
    .customizer-heading small { margin-top:3px; color:var(--text-muted); font-size:.78rem; }
    .customizer-widgets { display:flex; flex-wrap:wrap; gap:10px 24px; margin-top:14px; }
    .customizer-widget { min-width:190px; }
    .customizer-widget label { display:flex; align-items:center; gap:8px; cursor:pointer; font-size:.85rem; }
    .customizer-widget input { accent-color:var(--primary); }
    .customizer-order { display:flex; gap:4px; }
    .customizer-order button { border:1px solid var(--border); border-radius:6px; background:var(--surface-2); color:var(--text); cursor:pointer; }
    .customizer-order button:disabled { opacity:.35; cursor:default; }
    .class-count-list { list-style:none; padding:10px 22px 18px; }
    .class-count-list li { display:grid; grid-template-columns:70px 1fr 30px; gap:12px; align-items:center; padding:9px 0; }
    .class-count-list a { color:var(--text); font-weight:700; text-decoration:none; }
    .class-count-list a:hover { color:var(--primary); }
    .class-count-track { height:8px; border-radius:10px; background:var(--surface-3); overflow:hidden; }
    .class-count-track span { display:block; height:100%; border-radius:inherit; background:var(--grad-primary); transition:width .25s ease; }
    .class-count-list strong { color:var(--primary); text-align:left; font-variant-numeric:tabular-nums; }

    /* ── online users card ── */
    .online-list { padding: 6px 0 10px; }
    .online-row {
      display: grid;
      grid-template-columns: 10px 1fr auto auto;
      align-items: center;
      gap: 10px;
      padding: 9px 24px;
      transition: background .15s;
      &:hover { background: var(--surface-2); }
    }
    .online-dot {
      width: 9px; height: 9px; border-radius: 50%; flex-shrink: 0;
    }
    .dot-active  { background: #22c55e; box-shadow: 0 0 0 2px #dcfce7; }
    .dot-idle    { background: #f59e0b; box-shadow: 0 0 0 2px #fef3c7; }
    .dot-offline { background: var(--border); }
    .online-name { font-size: .875rem; font-weight: 600; color: var(--text); }
    .online-role { font-size: .72rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .online-status {
      font-size: .68rem; font-weight: 800; padding: 2px 8px; border-radius: 20px; white-space: nowrap;
    }
    .status-active  { background: #dcfce7; color: #166534; }
    .status-idle    { background: #fef3c7; color: #92400e; }
    .status-offline { background: var(--surface-2); color: var(--text-muted); }

    /* ══════════════════════════════════════════════════════
       CARD (base)
    ══════════════════════════════════════════════════════ */
    .card {
      background: var(--surface);
      border-radius: var(--radius-lg);
      border: 1px solid var(--border);
      box-shadow: var(--shadow);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .card-header {
      display: grid;
      grid-template-columns: 1fr auto;
      grid-template-rows: auto auto;
      column-gap: 12px;
      padding: 22px 24px 18px;
      border-bottom: 1px solid var(--border);
      background: var(--surface);
    }

    .card-eyebrow {
      grid-column: 1 / 2;
      grid-row: 1 / 2;
      font-size: 0.65rem;
      font-weight: 800;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      color: var(--primary);
      margin-bottom: 3px;
    }

    .card-title {
      grid-column: 1 / 2;
      grid-row: 2 / 3;
      font-size: 1.05rem;
      font-weight: 800;
      color: var(--text);
      letter-spacing: -0.3px;
    }

    .card-cta {
      grid-column: 2 / 3;
      grid-row: 1 / 3;
      align-self: center;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 0.75rem;
      font-weight: 700;
      color: var(--text-muted);
      text-decoration: none;
      padding: 5px 10px;
      border-radius: 20px;
      border: 1px solid var(--border);
      transition: all 0.18s;
      white-space: nowrap;

      svg { width: 14px; height: 14px; transition: transform 0.18s; }
      &:hover {
        color: var(--primary);
        border-color: var(--primary);
        background: var(--primary-light);
        svg { transform: translateX(-3px); }
      }
    }

    .card-body { padding: 6px 0; flex: 1; }

    /* ── shimmer ── */
    .shimmer-stack { padding: 16px 24px; display: flex; flex-direction: column; gap: 10px; }
    .shimmer {
      height: 13px;
      border-radius: 6px;
      background: linear-gradient(90deg,
        var(--surface-2) 0%,
        var(--surface-3) 45%,
        var(--surface-2) 100%);
      background-size: 300% 100%;
      animation: shimmer 1.5s ease-in-out infinite;
    }
    .w-full { width: 100%; }
    .w-3q   { width: 65%; }
    @keyframes shimmer { 0% { background-position: 100% 0; } 100% { background-position: -100% 0; } }

    /* ── nil state ── */
    .nil-state {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 22px 24px;
      color: var(--text-light);
      font-size: 0.85rem;
      font-weight: 500;
    }
    .nil-rule {
      width: 3px;
      height: 28px;
      border-radius: 3px;
      background: var(--border);
      flex-shrink: 0;
    }

    /* ── tasks ── */
    .task-list { list-style: none; padding: 4px 0 10px; }

    .task {
      display: flex;
      align-items: center;
      gap: 13px;
      padding: 10px 24px;
      transition: background 0.15s;

      &:hover { background: var(--surface-2); }

      &--done {
        > span { text-decoration: line-through; color: var(--text-light); }
        .task-check { color: var(--success); }
      }

      > span {
        font-size: 0.875rem;
        color: var(--text);
        font-weight: 500;
        line-height: 1.45;
      }
    }

    .task-check {
      width: 22px;
      height: 22px;
      padding: 0;
      background: none;
      border: none;
      cursor: pointer;
      color: var(--border);
      flex-shrink: 0;
      transition: color 0.18s, transform 0.15s;
      display: flex;
      align-items: center;
      justify-content: center;

      svg { width: 22px; height: 22px; }
      &:hover { color: var(--primary); transform: scale(1.12); }
    }

    /* ── events ── */
    .event-list { list-style: none; padding: 4px 0 10px; }

    .event {
      display: flex;
      align-items: flex-start;
      gap: 14px;
      padding: 11px 24px;
      transition: background 0.15s;
      &:hover { background: var(--surface-2); }
    }

    .event-stripe {
      width: 3px;
      min-height: 22px;
      border-radius: 3px;
      background: var(--grad-primary);
      flex-shrink: 0;
      margin-top: 2px;
    }

    .event-name {
      font-size: 0.875rem;
      font-weight: 600;
      color: var(--text);
      line-height: 1.4;
    }

    .event-chip {
      display: inline-block;
      margin-top: 4px;
      font-size: 0.66rem;
      font-weight: 800;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      color: var(--primary);
      background: var(--primary-light);
      border-radius: 4px;
      padding: 2px 8px;
    }

    /* ── card footer (upcoming) ── */
    .card-footer {
      border-top: 1px solid var(--border);
      padding: 14px 24px;
      background: var(--surface-2);
    }

    .footer-eyebrow {
      font-size: 0.63rem;
      font-weight: 800;
      letter-spacing: 1.2px;
      text-transform: uppercase;
      color: var(--text-light);
      margin-bottom: 9px;
    }

    .footer-row {
      display: flex;
      align-items: baseline;
      gap: 12px;
      padding: 3px 0;
    }

    .footer-date {
      font-size: 0.72rem;
      font-weight: 800;
      color: var(--primary);
      flex-shrink: 0;
      min-width: 44px;
    }

    .footer-text {
      font-size: 0.78rem;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    /* ══════════════════════════════════════════════════════
       NAV PANEL
    ══════════════════════════════════════════════════════ */
    .nav-panel {}

    .nav-eyebrow {
      font-size: 0.65rem;
      font-weight: 800;
      letter-spacing: 1.5px;
      text-transform: uppercase;
      color: var(--text-light);
      margin-bottom: 14px;
      padding-right: 2px;
    }

    .nav-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .nav-item {
      display: flex;
      align-items: center;
      gap: 0;
      text-decoration: none;
      color: inherit;
      background: var(--surface);
      border: 1px solid var(--brand-border, var(--border));
      border-radius: var(--radius-card, var(--radius));
      box-shadow: var(--shadow-sm);
      overflow: hidden;
      position: relative;
      transition: box-shadow 0.2s, transform 0.2s, border-color 0.2s;

      /* teal left-edge reveal */
      &::before {
        content: '';
        position: absolute;
        top: 0;
        right: 0;        /* RTL — border on the right side */
        bottom: 0;
        width: 3px;
        background: var(--grad-primary);
        transform: scaleY(0);
        transform-origin: bottom;
        border-radius: 0 var(--radius) var(--radius) 0;
        transition: transform 0.22s cubic-bezier(0.34, 1.56, 0.64, 1);
      }

      &:hover {
        border-color: var(--primary);
        box-shadow: var(--shadow), 0 0 0 3px var(--primary-glow);
        transform: translateY(-3px);

        &::before { transform: scaleY(1); }
        .nav-title { color: var(--primary); }
        .nav-arrow { opacity: 1; transform: translateX(-4px); }
      }
    }

    .nav-item-inner {
      flex: 1;
      padding: 18px 16px 18px 0;
      padding-right: 20px;
      min-width: 0;
    }

    .nav-item--attendance {
      border-color: #bfdbfe;
      background: linear-gradient(135deg, #f0f7ff 0%, #fafeff 100%);
      &::before { background: linear-gradient(to bottom, #3b82f6, #06b6d4); }
      &:hover { border-color: #3b82f6; box-shadow: var(--shadow), 0 0 0 3px rgba(59,130,246,0.15); }
      .nav-title { color: #1d4ed8; }
    }

    .nav-title {
      display: block;
      font-size: 0.92rem;
      font-weight: 800;
      color: var(--text);
      letter-spacing: -0.2px;
      margin-bottom: 3px;
      transition: color 0.18s;
    }

    .nav-desc {
      display: block;
      font-size: 0.73rem;
      color: var(--text-muted);
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .nav-badge {
      background: var(--danger);
      color: white;
      font-size: 0.66rem;
      font-weight: 900;
      min-width: 20px;
      height: 20px;
      border-radius: 10px;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 0 5px;
      flex-shrink: 0;
    }

    .nav-arrow {
      width: 18px;
      height: 18px;
      color: var(--text-light);
      margin-left: 12px;
      flex-shrink: 0;
      opacity: 0;
      transition: opacity 0.18s, transform 0.18s;
    }

    /* ══════════════════════════════════════════════════════
       RESPONSIVE
    ══════════════════════════════════════════════════════ */
    @media (max-width: 1060px) {
      .dashboard-tools { padding:12px 24px 0; }
      .dashboard-customizer { margin-inline:24px; }
      .body-grid {
        grid-template-columns: 1fr;
        padding: 24px 24px 48px;
      }
      .nav-panel { order: -1; }
      .nav-grid { grid-template-columns: repeat(4, 1fr); }
      .nav-desc { display: none; }
    }

    @media (max-width: 740px) {
      .hero-content {
        flex-direction: column;
        align-items: stretch;
        padding: 32px 24px 28px;
        gap: 24px;
      }
      .hero-video-wrap { align-self: flex-start; order: -1; width: 156px; height: 156px; border-radius: 50%; aspect-ratio: 1 / 1; }
      .hero-video { width: 100%; height: 100%; }
      .hero-metrics { justify-content: flex-start; width: 100%; }
      .metric { max-width: none; padding: 12px 16px 16px; }
      .metric-number { font-size: 2rem; }
      .hero-heading { font-size: 1.9rem; }
      .nav-grid { grid-template-columns: repeat(2, 1fr); }
    }

    @media (max-width: 740px) {
    .birthday-banner { padding: 10px 24px; }
    }

    @media (max-width: 480px) {
      .hero-video-wrap { width: 132px; height: 132px; border-radius: 50%; aspect-ratio: 1 / 1; }
      .hero-video { width: 100%; height: 100%; }
      .hero-heading { font-size: 1.65rem; }
      .hero-metrics { gap: 0; }
      .metric { padding: 10px 10px 14px; }
      .metric-number { font-size: 1.6rem; }
      .nav-grid { grid-template-columns: 1fr 1fr; }
    }
  `]
})
export class HomeComponent implements OnInit, OnDestroy {

  readonly tasksLoading = signal(true);
  readonly eventsLoading = signal(true);
  readonly tasks         = signal<Task[]>([]);
  readonly events        = signal<CalendarEvent[]>([]);
  readonly stats         = signal<DashboardStats | null>(null);
  readonly displayedStats = signal<{ attendancePercent: number | null; attendanceSessions: number | null; lessonsThisWeek: number | null; unreadMessages: number | null; totalStudents: number | null }>({
    attendancePercent: null, attendanceSessions: null, lessonsThisWeek: null, unreadMessages: null, totalStudents: null,
  });
  readonly customizeOpen = signal(false);
  readonly toastVisible  = signal(false);
  readonly birthdays = signal<BirthdayStudent[]>([]);
  readonly classesLoading = signal(true);
  readonly classCounts = signal<{ parallel: string; label: string; count: number }[]>([]);
  readonly onlineUsers = signal<OnlineUser[]>([]);
  private onlineInterval: ReturnType<typeof setInterval> | null = null;
  readonly dashboardOrder = signal<DashboardWidgetKey[]>(['tasks', 'events', 'classes']);
  readonly dashboardVisibility = signal<Record<DashboardWidgetKey, boolean>>({ tasks: true, events: true, classes: true });
  readonly dashboardWidgets: { key: DashboardWidgetKey; label: string }[] = [
    { key: 'tasks', label: 'משימות היום' },
    { key: 'events', label: 'אירועים' },
    { key: 'classes', label: 'תמונת מצב כיתתית' },
  ];

  readonly todayStr = new Date().toISOString().slice(0, 10);

  readonly todayLabel = new Date().toLocaleDateString('he-IL', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  });

  /** התאריך העברי של היום — תוספת קטנה לכותרת ה-Hero */
  readonly hebrewToday = formatHebrewDate(todayLocalDate());

  /** פסוק היום — נבחר לפי היום בשנה כדי שיתחלף מדי יום */
  readonly dayVerse = (() => {
    const verses = [
      'ואהבת לרעך כמוך',
      'שמחת ימים טובים מכל',
      'והיו חייך קדושים ומתוקים',
      'כל העולם כולו גשר צר מאוד',
      'ועשית עמו חסד ורחמים',
      'נר תורה ודרך ארץ',
      'ולמדתם אותם את בניכם',
    ];
    const start = new Date(new Date().getFullYear(), 0, 0);
    const dayOfYear = Math.floor((Date.now() - start.getTime()) / 86400000);
    return verses[dayOfYear % verses.length];
  })();

  /** משפט מרגיע כשאין משימות — מתחלף לפי היום בחודש */
  readonly emptyTasksPhrase = [
    'אין משימות להיום — יום נקי ליצירה',
    'היום פנוי — זמן טוב להתארגנות',
    'אין משימות — קחי נשימה ותיהני',
    'היום רגוע — תור פנוי לכל מה שדחית',
    'אין משימות להיום — סדר יום פתוח',
  ][new Date().getDate() % 5];

  /** המשימה שסומנה לאחרונה — עבור אנימציית הקונפטי */
  readonly lastCompletedTask = signal<Task | null>(null);

  readonly greetingSub = (() => {
    const h = new Date().getHours();
    if (h < 12) return 'בוקר טוב — הנה סיכום היום שלך';
    if (h < 17) return 'צהריים טובים — הנה מה שמחכה לך';
    return 'ערב טוב — הנה סיכום היום';
  })();

  readonly todayTasks = computed(() =>
    this.tasks().filter(t => t.due_date === this.todayStr)
  );
  readonly upcomingTasks = computed(() =>
    this.tasks().filter(t => t.due_date > this.todayStr && !t.completed)
  );
  readonly todayEvents = computed(() =>
    this.events().filter(e => e.event_date === this.todayStr)
  );
  readonly upcomingEvents = computed(() => {
    const limit = new Date();
    limit.setDate(limit.getDate() + 14);
    const limitStr = limit.toISOString().slice(0, 10);
    return this.events()
      .filter(e => e.event_date > this.todayStr && e.event_date <= limitStr)
      .sort((a, b) => a.event_date.localeCompare(b.event_date));
  });

  readonly modules = [
    { link: '/equipment', title: 'השאלת ציוד', desc: 'ניהול ציוד והשאלות', badge: 0, group: '', permission: 'equipment' },
    { link: '/students', title: 'תלמידות', desc: 'פרטים אישיים והיסטוריה', badge: 0, group: '', permission: 'students' },
    { link: '/teachers/search', title: 'חיפוש מורה', desc: 'חיפוש עם השלמה אוטומטית', badge: 0, group: '', permission: 'teachers' },
    { link: '/approvals', title: 'אישורים', desc: 'הפקת אישורי נוכחות', badge: 0, group: '', permission: 'approvals' },
    { link: '/exams', title: 'מבחנים', desc: 'ברקודים ורישום ציונים', badge: 0, group: '', permission: 'exams' },
    { link: '/schedule', title: 'מערכת שעות', desc: 'ניהול שיעורים שבועיים', badge: 0, group: 'attendance', permission: 'schedule' },
    { link: '/attendance/print', title: 'דפי נוכחות', desc: 'הדפסת דפים שבועיים', badge: 0, group: 'attendance', permission: 'attendance' },
    { link: '/attendance/scan', title: 'רישום נוכחות', desc: 'סריקת ברקוד שיעור', badge: 0, group: 'attendance', permission: 'attendance' },
    { link: '/pages', title: 'דפים', desc: 'נושאים ודפים אישיים', badge: 0, group: '', permission: 'pages' },
    { link: '/messages', title: 'הודעות', desc: 'שיחות פרטיות', badge: 0, group: '', permission: 'messages' },
    { link: '/calendar/personal', title: 'לוח שנה', desc: 'הלוח האישי ולוח הציוד', badge: 0, group: '', permission: 'calendar' },
    { link: '/admin', title: 'ניהול', desc: 'נתוני תלמידות ומסלולים', badge: 0, group: '', permission: 'admin_panel' },
  ];

  constructor(
    public  auth: AuthService,
    private http: HttpClient,
    private api:  ApiService,
  ) {}

  ngOnInit(): void {
    this.restoreDashboard();
    this.loadTasks();
    this.loadEvents();
    this.loadStats();
    if (this.auth.hasPermission('students')) {
      this.loadClassCounts();
      this.loadBirthdays();
    }
    else this.classesLoading.set(false);

    this.loadOnlineUsers();
    this.onlineInterval = setInterval(() => this.loadOnlineUsers(), 30000);

    // Welcome toast — show for 3.5 seconds
    setTimeout(() => this.toastVisible.set(true), 300);
    setTimeout(() => this.toastVisible.set(false), 3800);
  }

  ngOnDestroy(): void {
    Object.values(this._countUpTimers).forEach(id => clearInterval(id));
    if (this.onlineInterval) clearInterval(this.onlineInterval);
  }

  private loadOnlineUsers(): void {
    this.http.get<OnlineUser[]>('/api/users/online').subscribe({
      next: users => this.onlineUsers.set(users),
      error: () => {},
    });
  }

  daysUntil(dateStr: string): number {
    return Math.max(0, Math.round((new Date(dateStr + 'T12:00:00').getTime() - Date.now()) / 86400000));
  }

  widgetVisible(key: DashboardWidgetKey): boolean { return this.dashboardVisibility()[key]; }
  widgetOrder(key: DashboardWidgetKey): number { return this.dashboardOrder().indexOf(key); }
  classCountPercent(count: number): number {
    const largest = Math.max(1, ...this.classCounts().map(group => group.count));
    return Math.max(4, Math.round(count / largest * 100));
  }

  setWidgetVisible(key: DashboardWidgetKey, visible: boolean): void {
    this.dashboardVisibility.update(current => ({ ...current, [key]: visible }));
    this.saveDashboard();
  }

  moveWidget(key: DashboardWidgetKey, direction: -1 | 1): void {
    const order = [...this.dashboardOrder()];
    const from = order.indexOf(key);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= order.length) return;
    [order[from], order[to]] = [order[to], order[from]];
    this.dashboardOrder.set(order);
    this.saveDashboard();
  }

  resetDashboard(): void {
    this.dashboardOrder.set(['tasks', 'events', 'classes']);
    this.dashboardVisibility.set({ tasks: true, events: true, classes: true });
    this.saveDashboard();
  }

  private dashboardStorageKey(): string { return `dashboard:${this.auth.user()?.id ?? 'guest'}`; }

  private restoreDashboard(): void {
    try {
      const saved = JSON.parse(localStorage.getItem(this.dashboardStorageKey()) || 'null');
      const keys: DashboardWidgetKey[] = ['tasks', 'events', 'classes'];
      if (Array.isArray(saved?.order) && saved.order.length === keys.length &&
          keys.every(key => saved.order.includes(key))) this.dashboardOrder.set(saved.order);
      if (saved?.visibility && keys.every(key => typeof saved.visibility[key] === 'boolean')) {
        this.dashboardVisibility.set(saved.visibility);
      }
    } catch {
      this.resetDashboard();
    }
  }

  private saveDashboard(): void {
    try {
      localStorage.setItem(this.dashboardStorageKey(), JSON.stringify({
        order: this.dashboardOrder(), visibility: this.dashboardVisibility()
      }));
    } catch {
      console.warn('Unable to save dashboard preferences');
    }
  }

  private loadBirthdays(): void {
    this.http.get<BirthdayStudent[]>('/api/birthdays-today').subscribe({
      next: rows => this.birthdays.set(rows),
      error: () => this.birthdays.set([]),
    });
  }

  private loadClassCounts(): void {
    this.api.getStudentClasses().subscribe({
      next: rows => { this.classCounts.set(rows); this.classesLoading.set(false); },
      error: () => this.classesLoading.set(false),
    });
  }

  private loadTasks(): void {
    const to = new Date();
    to.setDate(to.getDate() + 7);
    this.http.get<Task[]>(`/api/tasks?from=${this.todayStr}&to=${to.toISOString().slice(0, 10)}`).subscribe({
      next: d  => { this.tasks.set(d);  this.tasksLoading.set(false); },
      error: () =>   this.tasksLoading.set(false),
    });
  }

  private loadEvents(): void {
    this.api.getCalendarEvents().subscribe({
      next: d  => { this.events.set(d);  this.eventsLoading.set(false); },
      error: () =>   this.eventsLoading.set(false),
    });
  }

  private loadStats(): void {
    this.http.get<{ attendancePercent?: number | null; attendanceSessions?: number; lessonsThisWeek?: number; unreadMessages?: number; totalStudents?: number }>('/api/stats').subscribe({
      next: d => {
        this.stats.set({
          attendancePercent: d.attendancePercent ?? null,
          attendanceSessions: d.attendanceSessions ?? 0,
          lessonsThisWeek:  d.lessonsThisWeek ?? 0,
          unreadMessages: d.unreadMessages ?? 0,
          totalStudents:  d.totalStudents ?? 0,
        });
        const m = this.modules;
        const msg = m.find(x => x.link === '/messages');
        if (msg && this.auth.hasPermission('messages')) msg.badge = d.unreadMessages ?? 0;

        this.animateCountUp('attendanceSessions', d.attendanceSessions ?? 0);
        this.animateCountUp('lessonsThisWeek',  d.lessonsThisWeek  ?? 0);
        this.animateCountUp('unreadMessages', d.unreadMessages ?? 0);
        this.animateCountUp('totalStudents',  d.totalStudents  ?? 0);
        // אחוז נוכחות לא עובר count-up רגיל אלא מציג ישירות
        this.displayedStats.update(s => ({ ...s, attendancePercent: d.attendancePercent ?? null }));
      },
      error: () => {
        this.stats.set({ attendancePercent: null, attendanceSessions: 0, lessonsThisWeek: 0, unreadMessages: 0, totalStudents: 0 });
        this.displayedStats.set({ attendancePercent: null, attendanceSessions: 0, lessonsThisWeek: 0, unreadMessages: 0, totalStudents: 0 });
      }
    });
  }

  private animateCountUp(key: keyof typeof this._countUpTimers, target: number): void {
    clearInterval(this._countUpTimers[key]);
    const duration = Math.min(900, 300 + target * 8);
    const steps    = 28;
    const interval = duration / steps;
    let current    = 0;
    this._countUpTimers[key] = setInterval(() => {
      current++;
      const eased = Math.round(this.easeOut(current / steps) * target);
      this.displayedStats.update(s => ({ ...s, [key]: eased }));
      if (current >= steps) {
        clearInterval(this._countUpTimers[key]);
        this.displayedStats.update(s => ({ ...s, [key]: target }));
      }
    }, interval) as unknown as number;
  }

  private easeOut(t: number): number { return 1 - Math.pow(1 - t, 3); }

  private _countUpTimers: Record<string, number> = {};

  toggleTask(task: Task): void {
    const next = !task.completed;
    this.http.patch(`/api/tasks/${task.id}/completion`, { completed: next }).subscribe({
      next: () => {
        if (next) this.lastCompletedTask.set(task);
        this.tasks.update(list =>
        list.map(t => t.id === task.id
          ? { ...t, completed: next, completed_at: next ? new Date().toISOString() : undefined }
          : t)
        );
      },
    });
  }

  /** השם הפרטי בלבד — בטוח מפני undefined */
  firstName(): string {
    const name = this.auth.user()?.name || '';
    const first = name.split(' ')[0];
    return first ?? name;
  }

  formatDate(dateStr: string): string {
    const d    = new Date(dateStr + 'T12:00:00');
    const diff = Math.round((d.getTime() - Date.now()) / 86400000);
    if (diff === 0) return 'היום';
    if (diff === 1) return 'מחר';
    if (diff <= 6) return d.toLocaleDateString('he-IL', { weekday: 'short' });
    return d.toLocaleDateString('he-IL', { day: 'numeric', month: 'short' });
  }
}
