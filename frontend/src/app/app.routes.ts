import { Routes } from '@angular/router';
import { authGuard } from './auth.guard';
import { seminarExtension } from './seminar';

export const routes: Routes = [
  ...(seminarExtension.publicRoutes ?? []),
  {
    path: 'welcome',
    loadComponent: () => import('./pages/welcome/welcome').then((m) => m.WelcomeComponent),
  },
  {
    path: 'login',
    loadComponent: () => import('./pages/login/login').then((m) => m.LoginComponent),
  },
  {
    path: '',
    canActivate: [authGuard],
    canActivateChild: [authGuard],
    children: [
      ...(seminarExtension.shellRoutes ?? []),
      { path: '', loadComponent: () => import('./pages/home/home').then((m) => m.HomeComponent) },
      {
        path: 'whats-new',
        loadComponent: () => import('./pages/whats-new/whats-new').then((m) => m.WhatsNewComponent),
      },
      {
        path: 'permission-denied',
        loadComponent: () => import('./pages/permission-denied/permission-denied').then((m) => m.PermissionDeniedComponent),
      },
      {
        path: 'approvals',
        loadComponent: () =>
          import('./pages/approvals/approvals').then((m) => m.ApprovalsComponent),
      },
      {
        path: 'approvals/single',
        loadComponent: () =>
          import('./pages/approvals/single-approval').then((m) => m.SingleApprovalComponent),
      },
      {
        path: 'approvals/workflow',
        loadComponent: () =>
          import('./pages/approvals/approval-requests').then((m) => m.ApprovalRequestsComponent),
      },
      {
        path: 'approvals/request',
        loadComponent: () =>
          import('./pages/approvals/approval-request-form').then((m) => m.ApprovalRequestFormComponent),
      },
      {
        path: 'equipment',
        loadComponent: () =>
          import('./pages/equipment-list/equipment-list').then((m) => m.EquipmentListComponent),
      },
      {
        path: 'equipment/new',
        loadComponent: () =>
          import('./pages/equipment-form/equipment-form').then((m) => m.EquipmentFormComponent),
      },
      {
        path: 'equipment/:id/edit',
        loadComponent: () =>
          import('./pages/equipment-form/equipment-form').then((m) => m.EquipmentFormComponent),
      },
      {
        path: 'equipment/:id',
        loadComponent: () =>
          import('./pages/equipment-detail/equipment-detail').then(
            (m) => m.EquipmentDetailComponent,
          ),
      },
      {
        path: 'scan',
        loadComponent: () => import('./pages/scan/scan').then((m) => m.ScanComponent),
      },
      {
        path: 'loans',
        loadComponent: () => import('./pages/loans/loans').then((m) => m.LoansComponent),
      },
      {
        path: 'calendar',
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'equipment' },
          {
            path: 'equipment',
            loadComponent: () => import('./pages/monthly-calendar/monthly-calendar').then((m) => m.MonthlyCalendarComponent),
            data: { view: 'equipment' },
          },
          {
            path: 'personal',
            loadComponent: () => import('./pages/monthly-calendar/monthly-calendar').then((m) => m.MonthlyCalendarComponent),
            data: { view: 'personal' },
          },
          {
            path: 'schedule',
            loadComponent: () => import('./pages/monthly-calendar/monthly-calendar').then((m) => m.MonthlyCalendarComponent),
            data: { view: 'schedule' },
          },
          {
            path: 'events/:id',
            loadComponent: () =>
              import('./pages/calendar-event-detail/calendar-event-detail').then(
                (m) => m.CalendarEventDetailComponent,
              ),
          },
        ],
      },
      { path: 'my-calendar', redirectTo: 'calendar/personal' },
      {
        path: 'messages',
        loadComponent: () => import('./pages/messages/messages').then((m) => m.MessagesComponent),
      },
      {
        path: 'admin',
        loadComponent: () => import('./pages/admin/admin').then((m) => m.AdminComponent),
      },
      { path: 'tracks', redirectTo: 'admin' },
      {
        path: 'checkout',
        loadComponent: () => import('./pages/checkout/checkout').then((m) => m.CheckoutComponent),
      },
      {
        path: 'exams',
        loadComponent: () => import('./pages/exams/exams').then((m) => m.ExamsComponent),
      },
      {
        path: 'exams/scan',
        loadComponent: () => import('./pages/exams/exam-scan').then((m) => m.ExamScanComponent),
      },
      {
        path: 'exams/:id/edit',
        loadComponent: () => import('./pages/exams/exam-editor').then((m) => m.ExamEditorComponent),
      },
      {
        path: 'exams/:id/grades',
        loadComponent: () => import('./pages/exams/exam-grades').then((m) => m.ExamGradesComponent),
      },
      {
        path: 'exams/:id/print',
        loadComponent: () => import('./pages/exams/exam-print').then((m) => m.ExamPrintComponent),
      },
      {
        path: 'database',
        loadComponent: () => import('./pages/database/database').then((m) => m.DatabaseComponent),
      },
      {
        path: 'reports',
        loadComponent: () => import('./pages/reports').then((m) => m.ReportsComponent),
      },
      {
        path: 'pages',
        loadComponent: () => import('./pages/pages/pages').then((m) => m.PagesComponent),
      },
      {
        path: 'students',
        loadComponent: () =>
          import('./pages/student-search/student-search').then((m) => m.StudentSearchComponent),
      },
      {
        path: 'graduates',
        loadComponent: () => import('./pages/graduates/graduates').then((m) => m.GraduatesComponent),
      },
      {
        path: 'teachers/search',
        loadComponent: () => import('./pages/teacher-search/teacher-search').then((m) => m.TeacherSearchComponent),
      },
      {
        path: 'teachers/:id',
        loadComponent: () => import('./pages/teacher-profile/teacher-profile').then((m) => m.TeacherProfileComponent),
      },
      {
        path: 'students-table',
        loadComponent: () => import('./pages/students-table/students-table').then((m) => m.StudentsTableComponent),
      },
      {
        path: 'fees',
        loadComponent: () => import('./pages/fees/fees').then((m) => m.FeesComponent),
      },
      {
        path: 'fees/:id',
        loadComponent: () => import('./pages/fees/fee-detail').then((m) => m.FeeDetailComponent),
      },
      {
        path: 'students/:id',
        loadComponent: () => import('./pages/student/student').then((m) => m.StudentComponent),
      },
      {
        path: 'schedule/tracks',
        loadComponent: () => import('./pages/schedule/track-schedule').then((m) => m.TrackScheduleComponent),
      },
      {
        path: 'schedule',
        loadComponent: () => import('./pages/schedule/schedule').then((m) => m.ScheduleComponent),
      },
      {
        path: 'schedule/now',
        loadComponent: () => import('./pages/schedule/day-board').then((m) => m.DayBoardComponent),
      },
      {
        path: 'schedule/print-sheets',
        loadComponent: () => import('./pages/schedule/schedule-print-sheets').then((m) => m.SchedulePrintSheetsComponent),
      },
      {
        path: 'schedule/rooms',
        loadComponent: () => import('./pages/room-map/room-map').then((m) => m.RoomMapComponent),
      },
      {
        path: 'schedule/print',
        loadComponent: () => import('./pages/attendance/attendance-print').then((m) => m.AttendancePrintComponent),
      },
      {
        path: 'attendance/scan',
        loadComponent: () => import('./pages/attendance/attendance-scan').then((m) => m.AttendanceScanComponent),
      },
      {
        path: 'attendance/students',
        loadComponent: () => import('./pages/attendance/attendance-overview').then((m) => m.AttendanceOverviewComponent),
      },
      {
        path: 'attendance/print',
        loadComponent: () => import('./pages/attendance/attendance-print').then((m) => m.AttendancePrintComponent),
      },
      {
        path: 'kiosk',
        loadComponent: () => import('./pages/kiosk/kiosk').then((m) => m.KioskComponent),
      },
      {
        path: 'favorites',
        loadComponent: () => import('./pages/favorites/favorites').then(m => m.FavoritesComponent),
      },
      {
        path: 'notification-settings',
        loadComponent: () => import('./pages/notification-settings/notification-settings').then(m => m.NotificationSettingsComponent),
      },
      {
        path: 'backups',
        loadComponent: () => import('./pages/backups/backups').then(m => m.BackupsComponent),
      },
      {
        path: 'search/advanced',
        loadComponent: () => import('./pages/advanced-search/advanced-search').then(m => m.AdvancedSearchComponent),
      },
      {
        path: 'integrations',
        loadComponent: () => import('./pages/integrations/integrations').then(m => m.IntegrationsComponent),
      },
      { path: '**', redirectTo: '' },
    ],
  },
];
