import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { ApiService } from '../../services/api.service';
import { getPeriodAvailability, ScheduleAvailabilityMap } from '../../utils/schedule-availability';
import { nameMatches } from '../../utils/name-search';

interface TrackScheduleSlot {
  id: number;
  track_id: number;
  study_year: string;
  teacher_id: number;
  teacher_name: string;
  teacher_subject: string | null;
  day_of_week: number;
  period_name: string;
  start_time: string;
  end_time: string;
  subject: string | null;
  room_number: string | null;
  room_name: string | null;
}

@Component({
  selector: 'app-track-schedule',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="page-header">
      <div>
        <h1>מערכות שעות למסלולים</h1>
        <p class="subtitle">מערכת שבועית נפרדת לכל מסלול ושנה</p>
      </div>
      <div class="header-actions">
        <input #importInput type="file" accept=".xlsx,.xls" hidden (change)="onImportFile($event)" />
        <button class="btn btn-secondary no-print" type="button" [disabled]="importing()" (click)="importInput.click()">ייבוא מאקסל</button>
        <button class="btn btn-secondary no-print" type="button" (click)="print()">הדפסה</button>
        <a routerLink="/schedule" class="btn btn-secondary no-print">חזרה למערכת השעות</a>
      </div>
    </div>

    <p *ngIf="pageError()" class="alert alert-error" role="alert">{{ pageError() }}</p>
    <section *ngIf="importResult() as result" class="card no-print" role="status">
      <h2>{{ result.applied ? 'הייבוא הושלם' : 'תצוגה מקדימה לייבוא' }}</h2>
      <p>
        {{ result.lessons }} שיעורים
        <ng-container *ngIf="result.removed"> · יוחלפו/הוחלפו {{ result.removed }} שיעורים קיימים</ng-container>
      </p>
      <p *ngIf="result.applied">המערכת שיובאה חוזרת מדי שבוע, ולכן היא חלה על כל השבועות הבאים עד סוף השנה ואין צורך להשלים אותה ידנית.</p>
      <ul *ngIf="result.warnings.length">
        <li *ngFor="let warning of result.warnings">{{ warning }}</li>
      </ul>
      <div class="timetable-actions">
        <button *ngIf="!result.applied" class="btn btn-primary" type="button"
          [disabled]="importing() || hasUnresolved(result)" (click)="confirmImport()">אישור וייבוא</button>
        <button class="btn btn-secondary" type="button" (click)="cancelImport()">{{ result.applied ? 'סגירה' : 'ביטול' }}</button>
      </div>
    </section>

    <ng-container *ngIf="importResult() as result">
    <div *ngIf="hasUnresolved(result)" class="import-modal-backdrop no-print">
      <div class="card import-modal" role="dialog" aria-modal="true" aria-label="התאמת שמות מהקובץ">
        <h2>יש להתאים שמות מהקובץ</h2>
        <div *ngFor="let name of result.unresolved_tracks" class="import-choice">
          <strong>מסלול "{{ name }}" לא זוהה — לאיזה מסלול הוא שייך?</strong>
          <select [ngModel]="trackChoices[name]" (ngModelChange)="trackChoices[name] = $event">
            <option value="">בחירה…</option>
            <option *ngFor="let track of tracks()" [value]="track.id">{{ track.name }}</option>
            <option value="skip">דילוג על שיעורי המסלול הזה</option>
          </select>
        </div>
        <div *ngFor="let name of result.unresolved_teachers" class="import-choice">
          <strong>המורה "{{ name }}" לא זוהתה — מי היא?</strong>
          <input type="search" placeholder="חיפוש מורה…" [ngModel]="teacherSearch[name]"
            (ngModelChange)="teacherSearch[name] = $event" />
          <select size="5" [ngModel]="teacherChoices[name]" (ngModelChange)="teacherChoices[name] = $event">
            <option *ngFor="let teacher of filteredTeachers(name)" [value]="teacher.id">{{ teacher.name }}</option>
            <option value="new">➕ הוספת מורה חדשה בשם "{{ name }}" (התמחות: שם המסלול)</option>
            <option value="skip">דילוג על השיעורים של מורה זו</option>
          </select>
        </div>
        <div class="timetable-actions">
          <button class="btn btn-primary" type="button" [disabled]="importing() || !choicesComplete(result)" (click)="applyChoices()">המשך</button>
          <button class="btn btn-secondary" type="button" (click)="cancelImport()">ביטול</button>
        </div>
      </div>
    </div>
    </ng-container>
    <div *ngIf="loadingMeta()" class="loading-state" role="status" aria-label="טעינת מסלולים ושעות">
      <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    </div>
    <div *ngIf="!loadingMeta() && !selectableTracks().length" class="card empty-state">
      <p>לא נמצאו מסלולים עם תלמידות.</p>
      <a routerLink="/admin">מעבר לניהול מסלולים</a>
    </div>

    <ng-container *ngIf="!loadingMeta() && selectableTracks().length">
      <section class="card selector-card no-print">
        <label>
          <span>מסלול</span>
          <select [ngModel]="selectedTrackId()" (ngModelChange)="selectTrack($event)">
            <option *ngFor="let track of selectableTracks()" [ngValue]="track.id">{{ track.name }}</option>
          </select>
        </label>
        <label>
          <span>שנה</span>
          <select [ngModel]="selectedYear()" (ngModelChange)="selectYear($event)">
            <option *ngFor="let year of studyYears()" [ngValue]="year.year">
              {{ year.year }}׳ · {{ year.student_count }} תלמידות
            </option>
          </select>
        </label>
        <div class="week-nav" aria-label="ניווט בין שבועות">
          <button class="icon-btn" type="button" (click)="changeWeek(-1)" aria-label="לשבוע הקודם" title="שבוע קודם">›</button>
          <span class="week-range">{{ formatWeekDate(weekStart()) }} – {{ formatWeekDate(weekEnd()) }}</span>
          <button class="icon-btn" type="button" (click)="changeWeek(1)" aria-label="לשבוע הבא" title="שבוע הבא">‹</button>
        </div>
      </section>

      <div *ngIf="loadingSchedule()" class="loading-state" role="status" aria-label="טעינת המערכת">
        <span class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
      </div>
      <section *ngIf="!loadingSchedule() && schedule()" class="card timetable-card">
        <div class="timetable-heading">
          <div>
            <span class="kicker">מערכת מסלול · שיעורים חוזרים כל שבוע</span>
            <h2>{{ schedule()!.track.name }} · שנה {{ schedule()!.study_year }}׳</h2>
          </div>
          <div class="heading-meta">
            <span class="meta-line">{{ schedule()!.student_count }} תלמידות במסלול ובשנה</span>
            <button class="btn btn-primary no-print" type="button" (click)="openAdd()">+ הוספת שיעור</button>
          </div>
        </div>

        <div class="timeline-scroll">
          <div class="timeline" [style.--timeline-height.px]="timelineHeight()">
            <div class="timeline-header">
              <div class="timeline-time-heading">שעה</div>
              <div *ngFor="let day of days; let dayIndex = index" class="timeline-day-heading">
                <span class="col-name">{{ day }}</span>
                <small class="day-date">{{ formatWeekDate(dateForDay(dayIndex)) }}</small>
              </div>
            </div>
            <div class="timeline-body">
              <div class="timeline-ruler">
                <span *ngFor="let minute of timelineHourMarkers()"
                      class="timeline-hour-label"
                      [style.top.px]="timelinePosition(minute)">
                  {{ formatTime(minute) }}
                </span>
              </div>
              <div *ngFor="let day of days; let dayIndex = index" class="timeline-day">
                <span *ngFor="let minute of timelineHourMarkers()"
                      class="timeline-gridline"
                      [style.top.px]="timelinePosition(minute)"
                      aria-hidden="true"></span>
                <div *ngFor="let period of unavailablePeriods(dayIndex)"
                     class="timeline-blocked"
                     [class.blocked-instruction]="periodAvailability(dayIndex, period) === 'instruction'"
                     [style.top.px]="timelineItemPosition(period.start_time)"
                     [style.height.px]="timelineItemHeight(period.start_time, period.end_time)">
                  {{ periodAvailability(dayIndex, period) === 'kodesh' ? 'קודש' : 'הוראה' }}
                </div>
                <article *ngFor="let slot of slotsForDay(dayIndex)"
                         class="lesson-card"
                         [style.--teacher-color]="teacherAccent(slot.teacher_id)"
                         [style.top.px]="timelineItemPosition(slot.start_time)"
                         [style.height.px]="timelineItemHeight(slot.start_time, slot.end_time)">
                  <strong class="lesson-subject">{{ slot.subject || slot.teacher_subject || slot.period_name }}</strong>
                  <span class="lesson-teacher">{{ slot.teacher_name }}</span>
                  <div class="lesson-meta">
                    <small class="lesson-time">{{ slot.start_time }}–{{ slot.end_time }}</small>
                    <small *ngIf="slot.room_number" class="lesson-room">חדר {{ slot.room_number }}</small>
                  </div>
                  <div class="lesson-actions no-print">
                    <button type="button" class="slot-icon" (click)="edit(slot)" title="עריכת שיעור" aria-label="עריכת שיעור">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>
                    </button>
                    <button type="button" class="slot-icon danger" (click)="remove(slot)" title="מחיקת שיעור" aria-label="מחיקת שיעור">
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5M14 11v5"/></svg>
                    </button>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </div>
      </section>

    </ng-container>

    <div *ngIf="formOpen()" class="modal-overlay no-print" (click)="closeForm()">
      <section class="editor-dialog" role="dialog" aria-modal="true"
               [attr.aria-labelledby]="'track-slot-title'" (click)="$event.stopPropagation()">
        <div class="dialog-heading">
          <h2 id="track-slot-title">{{ editingSlot() ? 'עריכת שיעור' : 'הוספת שיעור למסלול' }}</h2>
          <button type="button" class="dialog-close" aria-label="סגירה" [disabled]="saving()" (click)="closeForm()">×</button>
        </div>
        <form (ngSubmit)="save()">
          <div class="editor-grid">
            <label>
              <span>יום</span>
              <select name="day" [(ngModel)]="draft.day_of_week" (ngModelChange)="onDraftDayChange($event)" [disabled]="!!editingSlot()" required>
                <option *ngFor="let day of days; let i = index" [ngValue]="i">יום {{ day }}</option>
              </select>
            </label>
            <label>
              <span>שעת התחלה</span>
              <input name="start_time" type="time" [(ngModel)]="draft.start_time" required>
            </label>
            <label>
              <span>שעת סיום</span>
              <input name="end_time" type="time" [(ngModel)]="draft.end_time" required>
            </label>
            <label>
              <span>מורה</span>
              <select name="teacher" [(ngModel)]="draft.teacher_id" [disabled]="!trackTeachers().length" required>
                <option [ngValue]="null">בחרי מורה</option>
                <option *ngFor="let teacher of trackTeachers()" [ngValue]="teacher.id">
                  {{ teacher.name }}{{ teacher.subject ? ' · ' + teacher.subject : '' }}
                </option>
              </select>
            </label>
            <label>
              <span>מקצוע / נושא</span>
              <input name="subject" [(ngModel)]="draft.subject" maxlength="120" placeholder="לא חובה">
            </label>
            <label>
              <span>חדר</span>
              <select name="room" [(ngModel)]="draft.room_number">
                <option [ngValue]="null">ללא חדר קבוע</option>
                <option *ngFor="let room of rooms()" [ngValue]="room.number">{{ room.number }} · {{ room.name }}</option>
              </select>
            </label>
          </div>
          <p class="time-hint">אפשר לקבוע שעות מסלול גם אחרי 15:30. שעות קודש והוראה נשארות חסומות.</p>
          <p *ngIf="!trackTeachers().length" class="alert alert-error" role="status">
            לא נמצאו מורות שתחום ההתמחות שלהן תואם למסלול. יש לעדכן את תחום ההתמחות בפרטי המורה.
          </p>
          <p *ngIf="formError()" class="alert alert-error" role="alert">{{ formError() }}</p>
          <div class="editor-actions">
            <button class="btn btn-primary" type="submit" [disabled]="saving() || !availabilityLoaded() || !trackTeachers().length"
                    [attr.aria-label]="saving() ? 'שומרת שיעור' : 'שמירה'">
              <span *ngIf="saving()" class="loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <ng-container *ngIf="!saving()">שמירה</ng-container>
            </button>
            <button class="btn btn-secondary" type="button" [disabled]="saving()" (click)="closeForm()">ביטול</button>
          </div>
        </form>
      </section>
    </div>
  `,
  styles: [`
    .import-modal-backdrop { position: fixed; inset: 0; background: rgba(0, 0, 0, .45); display: grid; place-items: center; z-index: 50; }
    .import-modal { width: min(560px, 92vw); max-height: 85vh; overflow: auto; }
    .import-choice { display: grid; gap: .4rem; margin-bottom: 1rem; }
    .header-actions { display: flex; gap: 8px; flex-wrap: wrap; }
    /* ── סרגל בחירה ── */
    .selector-card { display: flex; align-items: flex-end; gap: 14px; flex-wrap: wrap; margin-bottom: 20px; }
    .selector-card label, .editor-grid label { display: grid; gap: 6px; min-width: 200px; }
    label > span { font-size: .82rem; font-weight: 700; color: var(--text-muted); }
    select, input { min-height: 40px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface-2); color: var(--text); font: inherit; font-weight: 600; }
    select:focus, input:focus { outline: none; border-color: var(--primary); box-shadow: 0 0 0 3px var(--primary-glow); }
    .week-nav { display: flex; align-items: center; gap: 6px; margin-inline-start: auto; }
    .icon-btn { width: 36px; height: 40px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface); font: inherit; font-size: 1.25rem; line-height: 1; cursor: pointer; color: var(--text); }
    .icon-btn:hover { border-color: var(--primary); color: var(--primary); }
    .week-range { display: inline-flex; align-items: center; justify-content: center; min-width: 210px; height: 40px; padding: 0 14px; border-radius: 9px; border: 1px solid var(--border); background: var(--surface-2); font-weight: 700; font-size: .9rem; white-space: nowrap; }

    /* ── כרטיס המערכת ── */
    .timetable-card { padding: 22px 24px; border-radius: 14px; }
    .timetable-heading { display: flex; justify-content: space-between; align-items: flex-end; gap: 16px; padding-bottom: 12px; margin-bottom: 16px; border-bottom: 2px solid var(--primary); }
    .kicker { display: block; font-size: .72rem; font-weight: 700; color: var(--primary); margin-bottom: 2px; }
    .timetable-heading h2 { margin: 0; font-size: 1.45rem; line-height: 1.2; }
    .heading-meta { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .meta-line { color: var(--text-muted); font-size: .85rem; }
    .timetable-actions { display: flex; gap: 8px; flex-wrap: wrap; }

    /* ── ציר הזמן ── */
    .timeline-scroll { overflow-x: auto; }
    .timeline { min-width: 620px; border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
    .timeline-header, .timeline-body { display: grid; grid-template-columns: 64px repeat(5, minmax(100px, 1fr)); direction: rtl; }
    .timeline-header { position: sticky; top: 0; z-index: 5; background: #f1f5f9; }
    .timeline-time-heading, .timeline-day-heading { padding: 10px 6px; border-inline-start: 1px solid #e2e8f0; border-bottom: 1px solid #e2e8f0; text-align: center; color: #0f172a; }
    .timeline-header > :first-child { border-inline-start: 0; }
    .timeline-time-heading { font-size: .8rem; font-weight: 700; color: #64748b; }
    .col-name { display: block; font-size: .92rem; font-weight: 800; }
    .day-date { display: block; margin-top: 1px; color: #64748b; font-size: .72rem; font-weight: 500; }
    .timeline-body { height: var(--timeline-height); }
    .timeline-ruler, .timeline-day { position: relative; height: var(--timeline-height); border-inline-start: 1px solid #e2e8f0; }
    .timeline-ruler { border-inline-start: 0; background: #f8fafc; }
    .timeline-hour-label { position: absolute; right: 0; left: 0; z-index: 2; text-align: center; transform: translateY(-50%); color: #64748b; direction: ltr; font-size: .74rem; font-weight: 600; }
    .timeline-day { background: #fff; }
    .timeline-gridline { position: absolute; right: 0; left: 0; z-index: 0; border-top: 1px solid #eef2f6; pointer-events: none; }
    .timeline-blocked {
      position: absolute; right: 0; left: 0; z-index: 1; box-sizing: border-box; display: grid; place-items: center; overflow: hidden;
      background: repeating-linear-gradient(-45deg, #fff, #fff 6px, #f1f5f9 6px, #f1f5f9 12px);
      color: #94a3b8; font-size: .72rem; font-weight: 700; pointer-events: none;
    }
    .blocked-instruction { background: repeating-linear-gradient(-45deg, #fff, #fff 6px, #f8fafc 6px, #f8fafc 12px); }

    /* ── כרטיסון שיעור ── */
    .lesson-card {
      position: absolute; right: 4px; left: 4px; z-index: 2; box-sizing: border-box; display: flex; flex-direction: column; gap: 2px;
      overflow: hidden; padding: 6px 8px; border: 0; border-radius: 7px; text-align: right; color: #0f172a;
      background: color-mix(in srgb, var(--teacher-color, #0B7F78) 11%, #fff);
      border-inline-start: 4px solid var(--teacher-color, #0B7F78);
      box-shadow: 0 1px 2px rgba(15, 23, 42, .06);
    }
    .lesson-subject { font-size: .86rem; font-weight: 800; line-height: 1.25; color: color-mix(in srgb, var(--teacher-color, #0B7F78) 45%, #0f172a); }
    .lesson-teacher { font-size: .76rem; font-weight: 600; color: #334155; }
    .lesson-subject, .lesson-teacher { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .lesson-meta { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 3px 4px; min-width: 0; margin-top: auto; }
    .lesson-time { flex: 0 0 auto; direction: ltr; font-size: .7rem; color: #64748b; }
    .lesson-room { white-space: nowrap; font-size: .68rem; font-weight: 700; line-height: 1.4; padding: 0 7px; border-radius: 999px; background: #fff; border: 1px solid rgba(15, 23, 42, .12); }
    .lesson-actions { position: absolute; top: 4px; left: 4px; display: flex; gap: 2px; opacity: 0; transition: opacity .15s; }
    .lesson-card:hover .lesson-actions, .lesson-card:focus-within .lesson-actions { opacity: 1; }
    @media (hover: none) { .lesson-actions { opacity: 1; } }
    .slot-icon { width: 22px; height: 22px; padding: 3px; display: grid; place-items: center; border-radius: 6px; cursor: pointer; background: #fff; color: #334155; border: 1px solid rgba(15, 23, 42, .1); box-shadow: 0 1px 2px rgba(15, 23, 42, .08); }
    .slot-icon svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
    .slot-icon:hover { color: var(--primary); }
    .slot-icon.danger:hover { color: var(--danger); }
    .editor-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
    .editor-actions { display: flex; gap: 8px; margin-top: 16px; }
    .modal-overlay { position: fixed; inset: 0; z-index: 1200; display: grid; place-items: center; padding: 16px; background: rgba(0, 0, 0, .48); }
    .editor-dialog { width: min(620px, 100%); max-height: min(90vh, 760px); overflow-y: auto; padding: 22px; border: 1px solid var(--border); border-radius: 16px; background: var(--surface); color: var(--text); box-shadow: var(--shadow-lg); }
    .dialog-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
    .dialog-heading h2 { margin: 0; font-size: 1.15rem; }
    .dialog-close { width: 36px; height: 36px; border: 0; border-radius: 50%; background: var(--surface-2); color: var(--text); cursor: pointer; font-size: 1.5rem; line-height: 1; }
    @media (max-width: 700px) {
      .selector-card { align-items: stretch; }
      .selector-card label { flex: 1 1 100%; }
      .timetable-heading { align-items: flex-start; flex-direction: column; }
      .timetable-actions { justify-items: stretch; width: 100%; }
      .week-navigation { justify-content: space-between; }
      .editor-dialog { padding: 18px; }
    }
    @media print {
      .no-print, .page-header .header-actions, .selector-card { display: none !important; }
      .page-header { margin-bottom: 8px; }
      .timetable-card { box-shadow: none; border: 0; padding: 0; }
      .timeline { min-width: 0; }
      .timeline-header, .timeline-body { grid-template-columns: 44px repeat(5, minmax(0, 1fr)); }
      .timeline-day-heading, .timeline-time-heading { padding: 5px 2px; font-size: 8px; }
      .lesson-card { right: 1px; left: 1px; padding: 2px; font-size: 8px; }
      .lesson-card span, .lesson-card small { font-size: 7px; }
    }
  `]
})
export class TrackScheduleComponent implements OnInit {
  readonly days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי'];
  /** צבע בולט וקבוע לכל מורה — אותו צבע כמו במערכת הקודש */
  teacherAccent(id: number) { return `hsl(${(Number(id) * 137) % 360} 55% 48%)`; }
  private readonly pixelsPerMinute = 1.8;
  private readonly defaultAvailability: ScheduleAvailabilityMap = { kodesh: {}, instruction: {} };
  tracks = signal<{ id: number; name: string; years: { year: string; student_count: number }[] }[]>([]);
  teachers = signal<{ id: number; name: string; subject: string | null; specialization: string | null; track_ids: number[] }[]>([]);
  periods = signal<{ id: number; name: string; start_time: string; end_time: string; is_break?: number }[]>([]);
  roomDefaults = signal<{ track_id: number; study_year: string; room_number: string }[]>([]);
  selectableTracks = computed(() => this.tracks().filter(track =>
    track.years.some(year => year.student_count > 0)
  ));
  lessonPeriods = computed(() => {
    const periods = new Map<string, { id?: number; name: string; start_time: string; end_time: string }>();
    for (const period of this.periods().filter(item => !item.is_break)) {
      periods.set(`${period.start_time}-${period.end_time}`, period);
    }
    for (const slot of this.schedule()?.slots || []) {
      const key = `${slot.start_time}-${slot.end_time}`;
      if (!periods.has(key)) {
        periods.set(key, {
          name: slot.period_name, start_time: slot.start_time, end_time: slot.end_time
        });
      }
    }
    return Array.from(periods.values()).sort((a, b) =>
      a.start_time.localeCompare(b.start_time) || a.end_time.localeCompare(b.end_time)
    );
  });
  private timelineRange = computed(() => {
    const times = [
      ...this.lessonPeriods().flatMap(period => [period.start_time, period.end_time]),
      ...(this.schedule()?.slots || []).flatMap(slot => [slot.start_time, slot.end_time])
    ].map(time => this.minutesFromTime(time)).filter((minute): minute is number => minute !== null);
    if (!times.length) return { start: 8 * 60, end: 20 * 60 };
    const start = Math.floor(Math.min(...times) / 60) * 60;
    const end = Math.ceil(Math.max(...times) / 60) * 60;
    return { start, end: Math.max(end, start + 60) };
  });
  timelineHourMarkers = computed(() => {
    const { start, end } = this.timelineRange();
    return Array.from({ length: (end - start) / 60 + 1 }, (_, index) => start + index * 60);
  });
  rooms = signal<{ number: string; name: string }[]>([]);
  availability = signal<ScheduleAvailabilityMap>(this.defaultAvailability);
  availabilityLoaded = signal(false);
  schedule = signal<{ track: { id: number; name: string }; study_year: string; student_count: number; slots: TrackScheduleSlot[] } | null>(null);
  selectedTrackId = signal<number | null>(null);
  selectedYear = signal('ה');
  weekOffset = signal(0);
  weekStart = computed(() => {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - date.getDay() + this.weekOffset() * 7);
    return date;
  });
  weekEnd = computed(() => this.dateForDay(4));
  loadingMeta = signal(true);
  loadingSchedule = signal(false);
  pageError = signal('');
  formError = signal('');
  formOpen = signal(false);
  saving = signal(false);
  editingSlot = signal<TrackScheduleSlot | null>(null);
  draft = {
    day_of_week: 0, start_time: '', end_time: '', teacher_id: null as number | null,
    subject: '', room_number: null as string | null
  };

  studyYears = computed(() => {
    const track = this.selectableTracks().find(item => item.id === this.selectedTrackId());
    return track?.years || [];
  });
  trackTeachers = computed(() => {
    const trackId = this.selectedTrackId();
    return this.teachers().filter(teacher => teacher.track_ids.includes(trackId ?? -1));
  });

  constructor(private api: ApiService) {}

  ngOnInit() {
    this.api.getKodeshAvailability().subscribe({
      next: value => {
        this.availability.set(value);
        this.availabilityLoaded.set(true);
      },
      error: error => this.pageError.set(error.error?.error || 'טעינת שעות קודש/הוראה נכשלה')
    });
    this.loadMeta();
  }

  importFile: File | null = null;
  importing = signal(false);
  importResult = signal<{
    dry_run: boolean; applied: boolean; lessons: number; removed: number;
    unresolved_tracks: string[]; unresolved_teachers: string[];
    years: { track: string; study_year: string; lessons: number }[]; warnings: string[];
  } | null>(null);
  private trackMap: Record<string, number | null> = {};
  private teacherMap: Record<string, number | 'new' | null> = {};
  trackChoices: Record<string, string> = {};
  teacherChoices: Record<string, string> = {};
  teacherSearch: Record<string, string> = {};

  hasUnresolved(result: { unresolved_tracks: string[]; unresolved_teachers: string[] }) {
    return result.unresolved_tracks.length > 0 || result.unresolved_teachers.length > 0;
  }

  filteredTeachers(name: string) {
    const term = (this.teacherSearch[name] || '').trim().toLocaleLowerCase('he');
    return this.teachers().filter(teacher => !term || nameMatches(teacher.name, term));
  }

  choicesComplete(result: { unresolved_tracks: string[]; unresolved_teachers: string[] }) {
    return result.unresolved_tracks.every(name => this.trackChoices[name]) &&
      result.unresolved_teachers.every(name => this.teacherChoices[name]);
  }

  applyChoices() {
    const result = this.importResult();
    if (!result || !this.choicesComplete(result)) return;
    for (const name of result.unresolved_tracks) {
      this.trackMap[name] = this.trackChoices[name] === 'skip' ? null : Number(this.trackChoices[name]);
    }
    for (const name of result.unresolved_teachers) {
      this.teacherMap[name] = ['skip', 'new'].includes(this.teacherChoices[name])
        ? (this.teacherChoices[name] === 'new' ? 'new' : null)
        : Number(this.teacherChoices[name]);
    }
    this.runImport(true);
  }

  onImportFile(event: Event) {
    const input = event.target as HTMLInputElement;
    this.importFile = input.files?.[0] || null;
    input.value = '';
    this.trackMap = {};
    this.teacherMap = {};
    this.trackChoices = {};
    this.teacherChoices = {};
    this.teacherSearch = {};
    if (this.importFile) this.runImport(true);
  }

  confirmImport() {
    this.runImport(false);
  }

  cancelImport() {
    this.importFile = null;
    this.importResult.set(null);
  }

  private runImport(dryRun: boolean) {
    if (!this.importFile) return;
    this.importing.set(true);
    this.pageError.set('');
    this.api.importTrackSchedule(this.importFile, dryRun, this.trackMap, this.teacherMap).subscribe({
      next: result => {
        this.importing.set(false);
        this.importResult.set(result);
        if (result.applied) {
          this.importFile = null;
          this.loadMeta();
        }
      },
      error: error => {
        this.importing.set(false);
        this.importResult.set(null);
        this.pageError.set(error.error?.error || 'ייבוא המערכת נכשל');
      }
    });
  }

  private loadMeta() {
    this.loadingMeta.set(true);
    this.api.getTrackScheduleMeta().subscribe({
      next: meta => {
        this.tracks.set(meta.tracks);
        this.teachers.set(meta.teachers);
        this.periods.set(meta.periods);
        this.rooms.set(meta.rooms);
        this.roomDefaults.set(meta.room_defaults);
        const current = this.selectedTrackId();
        const trackId = this.selectableTracks().some(track => track.id === current)
          ? current : this.selectableTracks()[0]?.id ?? null;
        this.selectedTrackId.set(trackId);
        if (trackId !== null) this.loadSchedule(trackId, this.selectedYear());
        this.loadingMeta.set(false);
      },
      error: error => {
        this.loadingMeta.set(false);
        this.pageError.set(error.error?.error || 'טעינת המסלולים נכשלה');
      }
    });
  }

  selectTrack(value: number | string) {
    const id = Number(value);
    if (!Number.isSafeInteger(id) || !this.selectableTracks().some(track => track.id === id)) return;
    this.selectedTrackId.set(id);
    const years = this.selectableTracks().find(track => track.id === id)?.years || [];
    const year = years.some(item => item.year === this.selectedYear()) ? this.selectedYear() : years[0]?.year || 'ה';
    this.selectedYear.set(year);
    this.loadSchedule(id, year);
  }

  selectYear(year: string) {
    this.selectedYear.set(year);
    const trackId = this.selectedTrackId();
    if (trackId !== null) this.loadSchedule(trackId, year);
  }

  dateForDay(day: number) {
    const date = new Date(this.weekStart());
    date.setDate(date.getDate() + day);
    return date;
  }

  formatWeekDate(date: Date) {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  }

  changeWeek(offset: number) {
    this.weekOffset.update(current => current + offset);
  }

  loadSchedule(trackId: number, year: string) {
    this.loadingSchedule.set(true);
    this.schedule.set(null);
    this.closeForm();
    this.pageError.set('');
    this.api.getTrackSchedule(trackId, year).subscribe({
      next: value => { this.schedule.set(value); this.loadingSchedule.set(false); },
      error: error => {
        this.loadingSchedule.set(false);
        this.pageError.set(error.error?.error || 'טעינת מערכת המסלול נכשלה');
      }
    });
  }

  slotsForDay(day: number) {
    return (this.schedule()?.slots || [])
      .filter(slot => slot.day_of_week === day)
      .sort((a, b) => a.start_time.localeCompare(b.start_time));
  }

  unavailablePeriods(day: number) {
    return this.lessonPeriods().filter(period => this.periodAvailability(day, period) !== 'track');
  }

  timelineHeight() {
    const { start, end } = this.timelineRange();
    return (end - start) * this.pixelsPerMinute;
  }

  timelinePosition(time: string | number) {
    const minute = typeof time === 'number' ? time : this.minutesFromTime(time);
    if (minute === null) return 0;
    return (minute - this.timelineRange().start) * this.pixelsPerMinute;
  }

  timelineDuration(start: string, end: string) {
    const startMinute = this.minutesFromTime(start);
    const endMinute = this.minutesFromTime(end);
    if (startMinute === null || endMinute === null || endMinute <= startMinute) return 0;
    return (endMinute - startMinute) * this.pixelsPerMinute;
  }

  timelineItemPosition(time: string) {
    return this.timelinePosition(time) + 1;
  }

  timelineItemHeight(start: string, end: string) {
    return Math.max(0, this.timelineDuration(start, end) - 2);
  }

  formatTime(minute: number) {
    const hours = Math.floor(minute / 60).toString().padStart(2, '0');
    const minutes = (minute % 60).toString().padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  private minutesFromTime(time: string) {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  }

  periodAvailability(day: number, period: { start_time: string; end_time: string }) {
    return getPeriodAvailability(this.selectedYear(), day, period, this.availability());
  }

  onDraftDayChange(day: number) {
    this.draft.day_of_week = Number(day);
  }

  openAdd(day = 0, period?: { start_time: string; end_time: string }) {
    this.editingSlot.set(null);
    this.formError.set('');
    this.draft = {
      day_of_week: day,
      start_time: period?.start_time || '',
      end_time: period?.end_time || '',
      teacher_id: null,
      subject: '',
      room_number: this.defaultRoomNumber(this.selectedTrackId(), this.selectedYear())
    };
    this.formOpen.set(true);
  }

  private defaultRoomNumber(trackId: number | null, studyYear: string) {
    if (trackId === null) return null;
    return this.roomDefaults().find(item => item.track_id === trackId && item.study_year === studyYear)?.room_number || null;
  }

  edit(slot: TrackScheduleSlot) {
    this.editingSlot.set(slot);
    this.formError.set('');
    this.draft = {
      day_of_week: slot.day_of_week,
      start_time: slot.start_time,
      end_time: slot.end_time,
      teacher_id: slot.teacher_id,
      subject: slot.subject || '',
      room_number: slot.room_number
    };
    this.formOpen.set(true);
  }

  closeForm() {
    this.formOpen.set(false);
    this.editingSlot.set(null);
    this.formError.set('');
  }

  save() {
    const trackId = this.selectedTrackId();
    const { teacher_id, start_time, end_time, day_of_week, subject, room_number } = this.draft;
    if (trackId === null || teacher_id === null || !start_time || !end_time) {
      this.formError.set('יש לבחור שעה ומורה');
      return;
    }
    if (end_time <= start_time) {
      this.formError.set('שעת הסיום חייבת להיות אחרי שעת ההתחלה');
      return;
    }
    if (this.periodAvailability(day_of_week, { start_time, end_time }) !== 'track') {
      this.formError.set('יש לבחור שעה שאינה מיועדת ללימודי קודש או הוראה');
      return;
    }
    this.saving.set(true);
    this.formError.set('');
    const request = this.editingSlot()
      ? this.api.updateTrackScheduleSlot(this.editingSlot()!.id, { teacher_id, start_time, end_time, subject, room_number }).pipe(map(() => undefined))
      : this.api.createTrackScheduleSlot(trackId, this.selectedYear(), { teacher_id, day_of_week, start_time, end_time, subject, room_number }).pipe(map(() => undefined));
    request.subscribe({
      next: () => {
        this.saving.set(false);
        this.closeForm();
        this.loadSchedule(trackId, this.selectedYear());
      },
      error: error => {
        this.saving.set(false);
        this.formError.set(error.error?.error || 'שמירת השיעור נכשלה');
      }
    });
  }

  remove(slot: TrackScheduleSlot) {
    if (!window.confirm(`למחוק את ${slot.period_name} ביום ${this.days[slot.day_of_week]} ממערכת המסלול?`)) return;
    this.api.deleteTrackScheduleSlot(slot.id).subscribe({
      next: () => {
        const trackId = this.selectedTrackId();
        if (trackId !== null) this.loadSchedule(trackId, this.selectedYear());
      },
      error: error => this.pageError.set(error.error?.error || 'מחיקת השיעור נכשלה')
    });
  }

  print() {
    window.print();
  }
}
