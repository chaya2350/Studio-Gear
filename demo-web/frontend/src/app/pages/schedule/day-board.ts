import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService, DayBoardLesson, ScheduleDayBoard } from '../../services/api.service';
import { formatHebrewDate, todayLocalDate } from '../../hebrew-date';

type Kind = DayBoardLesson['kind'];
type KindFilter = 'all' | Kind;
type View = 'map' | 'list';

interface Placed { lesson: DayBoardLesson; lane: number; }
interface Row { key: string; label: string; sub: string; kind: Kind; lanes: number; items: Placed[]; }
interface Section { kind: Kind; title: string; rows: Row[]; }
interface TimeGroup { start: string; end: string; lessons: DayBoardLesson[]; }

const KIND_TITLES: Record<Kind, string> = { class: 'קודש · כיתות', track: 'מסלולים', manual: 'שיבוצי חדרים' };
const KIND_LABELS: Record<Kind, string> = { class: 'קודש', track: 'מסלול', manual: 'חדר' };
const DEFAULT_LENGTH = 45;

function toMinutes(time: string): number {
  const [h, m] = (time || '').split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : 0;
}

function toTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}

function endOf(lesson: DayBoardLesson): number {
  return lesson.end_time ? toMinutes(lesson.end_time) : toMinutes(lesson.start_time) + DEFAULT_LENGTH;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function nowMinutesInIsrael(): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date());
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value || 0);
  return get('hour') * 60 + get('minute');
}

/** שיעורים שחופפים בזמן באותה שורה יורדים לנתיב נפרד */
function placeInLanes(lessons: DayBoardLesson[]): { items: Placed[]; lanes: number } {
  const laneEnds: number[] = [];
  const items = [...lessons]
    .sort((a, b) => a.start_time.localeCompare(b.start_time))
    .map(lesson => {
      const start = toMinutes(lesson.start_time);
      let lane = laneEnds.findIndex(end => end <= start);
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(0); }
      laneEnds[lane] = endOf(lesson);
      return { lesson, lane };
    });
  return { items, lanes: Math.max(1, laneEnds.length) };
}

@Component({
  selector: 'app-day-board',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
<main class="board-page" dir="rtl">
  <header class="board-hero">
    <div>
      <span class="eyebrow">לוח רוחבי</span>
      <h1>מה קורה בסמינר</h1>
      <p>יום {{ data()?.day_name || '' }} · {{ formatDate(date()) }} · {{ hebrewDate() }}</p>
    </div>
    <div class="date-nav">
      <button type="button" class="nav-btn" (click)="shiftDay(-1)" aria-label="היום הקודם">›</button>
      <input type="date" [ngModel]="date()" (ngModelChange)="setDate($event)" aria-label="בחירת תאריך">
      <button type="button" class="nav-btn" (click)="shiftDay(1)" aria-label="היום הבא">‹</button>
      <button type="button" class="today-btn" [class.on]="isToday()" (click)="setDate(today())">היום</button>
    </div>
  </header>

  <nav class="board-links">
    <a routerLink="/schedule">מערכת קודש</a>
    <a routerLink="/schedule/tracks">מערכות מסלולים</a>
    <a routerLink="/schedule/rooms">מפת חדרים</a>
  </nav>

  <p *ngIf="error()" class="board-error" role="alert">{{ error() }}</p>
  <p *ngIf="loading()" class="board-loading" role="status">טוען את הלוח…</p>

  <ng-container *ngIf="data() as d">
    <div *ngIf="d.holiday" class="holiday-banner">🕯 {{ d.holiday }} — אין לימודים כסדרם</div>
    <div *ngIf="d.day_of_week === 6" class="holiday-banner">שבת קודש — אין מערכת</div>

    <div *ngIf="d.events.length" class="events-row">
      <span class="events-title">אירועים היום:</span>
      <span *ngFor="let e of d.events" class="event-chip">
        <b>{{ e.title }}</b>
        <small>{{ e.all_day ? 'כל היום' : e.start_time + '–' + e.end_time }}{{ eventScope(e) }}</small>
      </span>
    </div>

    <section *ngIf="isToday() && d.lessons.length" class="now-panel">
      <div class="now-head">
        <span class="pulse" aria-hidden="true"></span>
        <h2>עכשיו · {{ nowLabel() }}</h2>
        <span class="now-count">{{ nowLessons().length }} שיעורים מתקיימים</span>
        <span *ngIf="nextStart() as next" class="next-hint">הבא בתור: {{ next }}</span>
      </div>
      <div class="now-cards" *ngIf="nowLessons().length; else quiet">
        <div *ngFor="let l of nowLessons()" class="now-card" [ngClass]="'k-' + l.kind">
          <span class="kind-tag">{{ kindLabel(l.kind) }}</span>
          <strong>{{ l.group }}</strong>
          <span>{{ l.subject || 'שיעור' }}</span>
          <span class="muted">{{ l.teacher_name }}<ng-container *ngIf="l.room_number"> · חדר {{ l.room_number }}</ng-container></span>
          <span class="muted ltr">{{ l.start_time }}–{{ l.end_time }}</span>
        </div>
      </div>
      <ng-template #quiet><p class="muted quiet">כרגע אין שיעור פעיל{{ nowMinutes() < dayStartMinutes() ? ' — היום עוד לא התחיל' : '' }}.</p></ng-template>
    </section>

    <div class="toolbar">
      <div class="seg" role="tablist" aria-label="תצוגה">
        <button type="button" [class.on]="view() === 'map'" (click)="view.set('map')">🗺 מפה</button>
        <button type="button" [class.on]="view() === 'list'" (click)="view.set('list')">☰ לפי שעות</button>
      </div>
      <div class="seg" aria-label="סינון">
        <button *ngFor="let k of kindFilters" type="button" [class.on]="kindFilter() === k.value" (click)="kindFilter.set(k.value)">
          {{ k.label }} <small>{{ countOf(k.value) }}</small>
        </button>
      </div>
      <input class="search" type="search" placeholder="חיפוש מורה, כיתה, מסלול, חדר…" [ngModel]="query()" (ngModelChange)="query.set($event)">
    </div>

    <p *ngIf="!filtered().length && d.day_of_week !== 6" class="empty">אין שיעורים להצגה ביום זה.</p>

    <!-- מפה: שורה לכל כיתה/מסלול, ציר זמן אופקי -->
    <div *ngIf="view() === 'map' && filtered().length" class="map-scroll">
      <div class="map">
        <div class="map-axis">
          <div class="label-col"></div>
          <div class="track">
            <span *ngFor="let h of hours()" class="hour" [style.inset-inline-start.%]="pos(h)">{{ toTime(h) }}</span>
          </div>
        </div>
        <ng-container *ngFor="let section of sections()">
          <div class="section-title" [ngClass]="'k-' + section.kind">{{ section.title }} <small>{{ section.rows.length }}</small></div>
          <div *ngFor="let row of section.rows" class="map-row">
            <div class="label-col"><strong>{{ row.label }}</strong><small *ngIf="row.sub">{{ row.sub }}</small></div>
            <div class="track" [style.height.px]="row.lanes * laneHeight + 8">
              <span *ngFor="let h of hours()" class="grid-line" [style.inset-inline-start.%]="pos(h)"></span>
              <span *ngFor="let b of breaks()" class="break-band" [style.inset-inline-start.%]="pos(b.start)" [style.width.%]="width(b.start, b.end)"></span>
              <div *ngFor="let p of row.items" class="block" [ngClass]="'k-' + p.lesson.kind"
                   [class.cancelled]="p.lesson.cancelled" [class.live]="isLive(p.lesson)"
                   [style.inset-inline-start.%]="pos(startOf(p.lesson))" [style.width.%]="width(startOf(p.lesson), endOf(p.lesson))"
                   [style.top.px]="p.lane * laneHeight + 4" [style.height.px]="laneHeight - 4"
                   [title]="tooltip(p.lesson)">
                <b>{{ p.lesson.subject || (p.lesson.kind === 'manual' ? p.lesson.group : 'שיעור') }}</b>
                <span>{{ p.lesson.teacher_name }}</span>
                <span *ngIf="p.lesson.room_number" class="room">חדר {{ p.lesson.room_number }}</span>
              </div>
              <span *ngIf="showNowLine()" class="now-line" [style.inset-inline-start.%]="pos(nowMinutes())"></span>
            </div>
          </div>
        </ng-container>
      </div>
    </div>

    <!-- רשימה לפי שעות -->
    <div *ngIf="view() === 'list' && filtered().length" class="list">
      <section *ngFor="let g of timeGroups()" class="time-group" [class.live]="isLiveRange(g.start, g.end)">
        <div class="time-head ltr">{{ g.start }}–{{ g.end }}<span *ngIf="isLiveRange(g.start, g.end)" class="live-tag">עכשיו</span></div>
        <div class="time-items">
          <div *ngFor="let l of g.lessons" class="list-item" [ngClass]="'k-' + l.kind" [class.cancelled]="l.cancelled">
            <span class="kind-tag">{{ kindLabel(l.kind) }}</span>
            <strong>{{ l.group }}</strong>
            <span>{{ l.subject }}</span>
            <span class="muted">{{ l.teacher_name }}</span>
            <span class="room-pill" *ngIf="l.room_number">חדר {{ l.room_number }}</span>
            <span *ngIf="l.cancelled" class="cancel-tag">בוטל</span>
          </div>
        </div>
      </section>
    </div>

    <div class="legend">
      <span><i class="k-class"></i>קודש</span><span><i class="k-track"></i>מסלול</span><span><i class="k-manual"></i>שיבוץ חדר</span>
      <span><i class="cancelled-swatch"></i>בוטל</span><span><i class="break-swatch"></i>הפסקה</span>
    </div>
  </ng-container>
</main>
  `,
  styles: [`
    .board-page { display: grid; gap: 16px; }
    .board-hero { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; flex-wrap: wrap;
      padding: 22px 26px; border-radius: var(--radius); background: var(--grad-primary); color: #fff; box-shadow: var(--shadow-primary); }
    .board-hero h1 { margin: 2px 0 4px; font-size: 1.7rem; color: #fff; }
    .board-hero p { margin: 0; opacity: .92; font-weight: 600; }
    .eyebrow { font-size: .78rem; font-weight: 800; letter-spacing: .04em; opacity: .85; }
    .date-nav { display: flex; gap: 6px; align-items: center; }
    .date-nav input { height: 40px; padding: 0 10px; border-radius: 10px; border: 0; font: inherit; font-weight: 700; }
    .nav-btn, .today-btn { height: 40px; min-width: 40px; border-radius: 10px; border: 1px solid rgba(255,255,255,.5);
      background: rgba(255,255,255,.15); color: #fff; font: inherit; font-weight: 800; font-size: 1.1rem; cursor: pointer; }
    .today-btn { font-size: .9rem; padding: 0 14px; }
    .today-btn.on { background: #fff; color: var(--primary-dark); }
    .board-links { display: flex; gap: 8px; flex-wrap: wrap; }
    .board-links a { padding: 6px 12px; border-radius: 999px; background: var(--surface); border: 1px solid var(--border);
      color: var(--text-muted); font-size: .85rem; font-weight: 700; text-decoration: none; }
    .board-links a:hover { color: var(--primary); border-color: var(--primary); }
    .board-error { color: var(--danger); font-weight: 700; }
    .board-loading, .empty, .quiet { color: var(--text-muted); }
    .holiday-banner { padding: 12px 16px; border-radius: var(--radius-sm); background: var(--warning-soft); color: #92400e; font-weight: 800; }
    .events-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .events-title { font-weight: 800; color: var(--text-muted); font-size: .88rem; }
    .event-chip { display: inline-flex; gap: 6px; align-items: baseline; padding: 6px 12px; border-radius: 999px;
      background: #eff6ff; border: 1px solid #bfdbfe; color: #1e3a8a; font-size: .85rem; }

    .now-panel { padding: 16px 18px; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--border); box-shadow: var(--shadow-sm); }
    .now-head { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 12px; }
    .now-head h2 { margin: 0; font-size: 1.15rem; }
    .pulse { width: 10px; height: 10px; border-radius: 50%; background: var(--danger); box-shadow: 0 0 0 0 rgba(225,29,72,.5); animation: pulse 1.6s infinite; }
    @keyframes pulse { to { box-shadow: 0 0 0 10px rgba(225,29,72,0); } }
    .now-count { font-weight: 700; color: var(--primary-dark); }
    .next-hint { margin-inline-start: auto; color: var(--text-muted); font-size: .88rem; font-weight: 600; }
    .now-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
    .now-card { display: grid; gap: 2px; padding: 10px 12px; border-radius: var(--radius-sm); background: var(--surface-2);
      border-inline-start: 4px solid var(--kc); font-size: .9rem; }
    .muted { color: var(--text-muted); font-size: .85rem; }
    .ltr { direction: ltr; text-align: right; }

    .toolbar { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
    .seg { display: inline-flex; padding: 3px; border-radius: 11px; background: var(--surface-2); border: 1px solid var(--border); }
    .seg button { border: 0; background: none; padding: 7px 12px; border-radius: 8px; font: inherit; font-size: .88rem; font-weight: 700; color: var(--text-muted); cursor: pointer; }
    .seg button.on { background: var(--surface); color: var(--primary-dark); box-shadow: var(--shadow-xs); }
    .seg small { opacity: .7; }
    .search { flex: 1; min-width: 200px; height: 40px; padding: 0 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); color: var(--text); font: inherit; }
    .search:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-glow); }

    .k-class { --kc: #0d9488; --kbg: #ccfbf1; }
    .k-track { --kc: #7c3aed; --kbg: #ede9fe; }
    .k-manual { --kc: #d97706; --kbg: #fef3c7; }
    .kind-tag { justify-self: start; padding: 1px 8px; border-radius: 999px; background: var(--kbg); color: var(--kc); font-size: .72rem; font-weight: 800; }

    .map-scroll { overflow-x: auto; border-radius: var(--radius); border: 1px solid var(--border); background: var(--surface); box-shadow: var(--shadow-sm); }
    .map { min-width: 1100px; }
    .map-axis, .map-row { display: grid; grid-template-columns: 160px 1fr; }
    .map-axis { position: sticky; top: 0; z-index: 4; background: var(--surface-2); border-bottom: 1px solid var(--border); height: 30px; }
    .label-col { display: grid; align-content: center; padding: 4px 12px; border-inline-end: 1px solid var(--border); background: var(--surface); }
    .map-axis .label-col { background: var(--surface-2); }
    .label-col small { color: var(--text-muted); font-size: .75rem; }
    .track { position: relative; margin-inline: 18px; }
    .hour { position: absolute; top: 6px; transform: translateX(50%); font-size: .75rem; font-weight: 700; color: var(--text-muted); unicode-bidi: isolate; }
    .section-title { padding: 8px 12px; font-weight: 800; font-size: .9rem; color: var(--kc); background: var(--kbg); border-block: 1px solid var(--border); }
    .map-row { border-bottom: 1px solid var(--surface-3); }
    .map-row:hover { background: var(--primary-light); }
    .grid-line { position: absolute; top: 0; bottom: 0; border-inline-start: 1px dashed var(--surface-3); }
    .break-band { position: absolute; top: 0; bottom: 0; background: repeating-linear-gradient(135deg, transparent 0 5px, rgba(148,163,184,.13) 5px 10px); }
    .block { position: absolute; z-index: 1; display: flex; flex-direction: column; justify-content: center; overflow: hidden;
      padding: 2px 7px; border-radius: 7px; background: var(--kbg); border-inline-start: 3px solid var(--kc);
      font-size: .74rem; line-height: 1.2; white-space: nowrap; cursor: default; transition: transform var(--transition); }
    .block:hover { z-index: 3; transform: scale(1.04); box-shadow: var(--shadow); overflow: visible; min-width: max-content; }
    .block b { color: var(--kc); overflow: hidden; text-overflow: ellipsis; }
    .block span { overflow: hidden; text-overflow: ellipsis; color: var(--text); }
    .block .room { color: var(--text-muted); }
    .block.live { box-shadow: 0 0 0 2px var(--kc); }
    .block.cancelled, .list-item.cancelled { background: var(--surface-2); border-color: var(--text-light); opacity: .6; }
    .block.cancelled b, .list-item.cancelled strong { text-decoration: line-through; color: var(--text-muted); }
    .now-line { position: absolute; top: 0; bottom: 0; z-index: 2; border-inline-start: 2px solid var(--danger); pointer-events: none; }

    .list { display: grid; gap: 10px; }
    .time-group { display: grid; grid-template-columns: 120px 1fr; border-radius: var(--radius-sm); background: var(--surface); border: 1px solid var(--border); overflow: hidden; }
    .time-group.live { border-color: var(--danger); box-shadow: 0 0 0 2px var(--danger-soft); }
    .time-head { display: grid; align-content: start; gap: 6px; padding: 12px; background: var(--surface-2); font-weight: 800; font-size: 1rem; }
    .live-tag { justify-self: end; padding: 1px 8px; border-radius: 999px; background: var(--danger); color: #fff; font-size: .72rem; }
    .time-items { display: grid; }
    .list-item { display: grid; grid-template-columns: 64px minmax(120px, 1.2fr) 1fr 1fr auto auto; gap: 10px; align-items: center;
      padding: 8px 12px; border-bottom: 1px solid var(--surface-3); border-inline-start: 4px solid var(--kc); font-size: .9rem; }
    .list-item:last-child { border-bottom: 0; }
    .room-pill { padding: 2px 9px; border-radius: 999px; background: var(--surface-2); font-size: .8rem; font-weight: 700; }
    .cancel-tag { color: var(--danger); font-weight: 800; font-size: .8rem; }

    .legend { display: flex; gap: 16px; flex-wrap: wrap; font-size: .82rem; color: var(--text-muted); }
    .legend span { display: inline-flex; align-items: center; gap: 6px; }
    .legend i { width: 14px; height: 14px; border-radius: 4px; background: var(--kbg); border-inline-start: 3px solid var(--kc); }
    .legend .cancelled-swatch { background: var(--surface-2); border-inline-start: 3px solid var(--text-light); }
    .legend .break-swatch { background: repeating-linear-gradient(135deg, transparent 0 3px, rgba(148,163,184,.4) 3px 6px); border: 0; }

    @media (max-width: 720px) {
      .list-item { grid-template-columns: auto 1fr; }
      .time-group { grid-template-columns: 1fr; }
    }
    @media print {
      .date-nav, .board-links, .toolbar, .now-panel { display: none; }
      .board-hero { background: none; color: #000; box-shadow: none; padding: 0; }
      .board-hero h1 { color: #000; }
      .map-scroll { overflow: visible; border: 0; box-shadow: none; }
    }
  `],
})
export class DayBoardComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private timer?: ReturnType<typeof setInterval>;

  readonly laneHeight = 46;
  readonly toTime = toTime;
  readonly endOf = endOf;
  readonly kindFilters: { value: KindFilter; label: string }[] = [
    { value: 'all', label: 'הכל' }, { value: 'class', label: 'קודש' },
    { value: 'track', label: 'מסלולים' }, { value: 'manual', label: 'שיבוצי חדרים' },
  ];

  readonly date = signal(todayLocalDate());
  readonly today = signal(todayLocalDate());
  readonly data = signal<ScheduleDayBoard | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly view = signal<View>('map');
  readonly kindFilter = signal<KindFilter>('all');
  readonly query = signal('');
  readonly nowMinutes = signal(nowMinutesInIsrael());

  readonly isToday = computed(() => this.date() === this.today());
  readonly hebrewDate = computed(() => formatHebrewDate(this.date()));
  readonly nowLabel = computed(() => toTime(this.nowMinutes()));

  readonly filtered = computed(() => {
    const lessons = this.data()?.lessons || [];
    const kind = this.kindFilter();
    const q = this.query().trim().toLowerCase();
    return lessons.filter(l => (kind === 'all' || l.kind === kind) && (!q ||
      [l.group, l.subject, l.teacher_name, l.room_number || ''].some(v => v.toLowerCase().includes(q))));
  });

  /** גבולות ציר הזמן — משעה עגולה לשעה עגולה */
  readonly dayStartMinutes = computed(() => {
    const starts = [...(this.data()?.lessons || []).map(l => toMinutes(l.start_time)), ...(this.data()?.periods || []).map(p => toMinutes(p.start_time))];
    return starts.length ? Math.floor(Math.min(...starts) / 60) * 60 : 8 * 60;
  });
  readonly dayEndMinutes = computed(() => {
    const ends = [...(this.data()?.lessons || []).map(endOf), ...(this.data()?.periods || []).map(p => toMinutes(p.end_time))];
    const end = ends.length ? Math.ceil(Math.max(...ends) / 60) * 60 : 16 * 60;
    return Math.max(end, this.dayStartMinutes() + 60);
  });
  readonly spanMinutes = computed(() => this.dayEndMinutes() - this.dayStartMinutes());
  readonly hours = computed(() => {
    const list: number[] = [];
    for (let m = this.dayStartMinutes(); m <= this.dayEndMinutes(); m += 60) list.push(m);
    return list;
  });
  readonly breaks = computed(() => (this.data()?.periods || []).filter(p => p.is_break)
    .map(p => ({ start: toMinutes(p.start_time), end: toMinutes(p.end_time) })));
  readonly showNowLine = computed(() => this.isToday() && this.nowMinutes() >= this.dayStartMinutes() && this.nowMinutes() <= this.dayEndMinutes());

  readonly sections = computed<Section[]>(() => {
    const byRow = new Map<string, { label: string; sub: string; kind: Kind; lessons: DayBoardLesson[] }>();
    for (const l of this.filtered()) {
      const key = l.kind === 'manual' ? `manual-${l.room_number}` : `${l.kind}-${l.group}`;
      const label = l.kind === 'track' ? (l.track_name || l.group)
        : l.kind === 'manual' ? `חדר ${l.room_number}` : l.group;
      const sub = l.kind === 'track' ? `שנה ${l.study_year}׳` : '';
      if (!byRow.has(key)) byRow.set(key, { label, sub, kind: l.kind, lessons: [] });
      byRow.get(key)!.lessons.push(l);
    }
    return (['class', 'track', 'manual'] as Kind[]).map(kind => ({
      kind,
      title: KIND_TITLES[kind],
      rows: [...byRow.entries()].filter(([, r]) => r.kind === kind)
        .sort(([, a], [, b]) => a.label.localeCompare(b.label, 'he', { numeric: true }) || a.sub.localeCompare(b.sub, 'he'))
        .map(([key, r]) => ({ key, label: r.label, sub: r.sub, kind, ...placeInLanes(r.lessons) })),
    })).filter(s => s.rows.length);
  });

  readonly timeGroups = computed<TimeGroup[]>(() => {
    const groups = new Map<string, TimeGroup>();
    for (const l of [...this.filtered()].sort((a, b) => a.start_time.localeCompare(b.start_time) || a.kind.localeCompare(b.kind) || a.group.localeCompare(b.group, 'he', { numeric: true }))) {
      const end = toTime(endOf(l));
      const key = `${l.start_time}-${end}`;
      if (!groups.has(key)) groups.set(key, { start: l.start_time, end, lessons: [] });
      groups.get(key)!.lessons.push(l);
    }
    return [...groups.values()];
  });

  readonly nowLessons = computed(() => (this.data()?.lessons || [])
    .filter(l => !l.cancelled && this.isLive(l))
    .sort((a, b) => a.kind.localeCompare(b.kind) || a.group.localeCompare(b.group, 'he', { numeric: true })));
  readonly nextStart = computed(() => {
    const now = this.nowMinutes();
    const next = (this.data()?.lessons || []).filter(l => !l.cancelled && toMinutes(l.start_time) > now)
      .map(l => l.start_time).sort()[0];
    return next || '';
  });

  ngOnInit() {
    const fromUrl = this.route.snapshot.queryParamMap.get('date');
    if (fromUrl && /^\d{4}-\d{2}-\d{2}$/.test(fromUrl)) this.date.set(fromUrl);
    this.load();
    this.timer = setInterval(() => {
      this.nowMinutes.set(nowMinutesInIsrael());
      this.today.set(todayLocalDate());
    }, 30_000);
  }

  ngOnDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  setDate(value: string) {
    if (!value || value === this.date()) return;
    this.date.set(value);
    this.router.navigate([], { queryParams: { date: value === this.today() ? null : value }, replaceUrl: true });
    this.load();
  }

  /** מעבר יום קדימה/אחורה, מדלג על שבת */
  shiftDay(direction: 1 | -1) {
    let next = addDays(this.date(), direction);
    if (new Date(`${next}T12:00:00Z`).getUTCDay() === 6) next = addDays(next, direction);
    this.setDate(next);
  }

  load() {
    const requested = this.date();
    this.loading.set(true);
    this.error.set('');
    this.api.getScheduleDayBoard(requested).subscribe({
      next: board => {
        if (requested !== this.date()) return;
        this.data.set(board);
        this.today.set(board.today);
        this.loading.set(false);
      },
      error: err => {
        if (requested !== this.date()) return;
        this.data.set(null);
        this.error.set(err?.error?.error || 'שגיאה בטעינת הלוח');
        this.loading.set(false);
      },
    });
  }

  startOf(lesson: DayBoardLesson) { return toMinutes(lesson.start_time); }

  pos(minutes: number): number {
    return ((minutes - this.dayStartMinutes()) / this.spanMinutes()) * 100;
  }

  width(start: number, end: number): number {
    return Math.max(((end - start) / this.spanMinutes()) * 100, 0.8);
  }

  isLive(lesson: DayBoardLesson): boolean {
    return this.isToday() && toMinutes(lesson.start_time) <= this.nowMinutes() && endOf(lesson) > this.nowMinutes();
  }

  isLiveRange(start: string, end: string): boolean {
    return this.isToday() && toMinutes(start) <= this.nowMinutes() && toMinutes(end) > this.nowMinutes();
  }

  countOf(kind: KindFilter): number {
    const lessons = this.data()?.lessons || [];
    return kind === 'all' ? lessons.length : lessons.filter(l => l.kind === kind).length;
  }

  kindLabel(kind: Kind) { return KIND_LABELS[kind]; }

  tooltip(l: DayBoardLesson): string {
    return [`${l.start_time}–${toTime(endOf(l))}`, l.group, l.subject, l.teacher_name, l.room_number ? `חדר ${l.room_number}` : 'ללא חדר',
      l.cancelled ? 'בוטל' : ''].filter(Boolean).join(' · ');
  }

  eventScope(e: ScheduleDayBoard['events'][number]): string {
    if (e.class_scope === 'class') return ` · ${e.class_year}${e.class_parallel}`;
    if (e.class_scope === 'grade') return ` · שכבה ${e.class_year}`;
    return '';
  }

  formatDate(date: string): string {
    const [y, m, d] = date.split('-');
    return `${d}/${m}/${y}`;
  }
}
