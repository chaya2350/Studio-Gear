import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Equipment, EquipmentMaintenanceRecord, Loan, Category, Student } from '../models';
import { backgroundLoadingContext } from './loading.interceptor';

export interface PaymentConfig { provider: 'mock' | 'pelecard' | 'disabled'; enabled: boolean; isTest: boolean; }
export interface PaymentSession { sessionId: string; url: string; returnOrigin: string; isTest: boolean; }
export interface ApprovalSigner { id: number; title: string; has_image: boolean; image_url: string | null; }
export interface SavedPaymentCard { paymentMethodId: number; last4: string; expiry: string; holder: string; }

export interface UnknownSpecializationItem {
  value: string;
  count: number;
  teachers: string[];
  suggestion: string | null;
}

export type TeacherImportResponse =
  | { imported: number; skipped: number; needs_mapping?: undefined }
  | { needs_mapping: true; unknown: UnknownSpecializationItem[]; options: string[] };

export interface CalendarEvent {
  id: number;
  title: string;
  event_date: string;
  hebrew_year: number;
  category: string;
  source_sheet: string;
  notes: string;
  all_day: number;
  start_time: string | null;
  end_time: string | null;
  class_scope: 'none' | 'all' | 'grade' | 'class';
  class_year: string | null;
  class_parallel: string | null;
  is_school_holiday: number;
}

export interface CalendarImportResult {
  imported: number;
  sheets: number;
  warnings: string[];
}

export interface DayBoardLesson {
  key: string;
  kind: 'class' | 'track' | 'manual';
  teacher_id: number | null;
  teacher_name: string;
  group: string;
  class_year?: string;
  class_parallel?: string;
  track_name?: string;
  study_year?: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  subject: string;
  room_number: string | null;
  cancelled: boolean;
}

export interface ScheduleDayBoard {
  date: string;
  today: string;
  day_of_week: number;
  day_name: string;
  week_start: string;
  holiday: string | null;
  events: { id: number; title: string; category: string | null; all_day: number; start_time: string | null; end_time: string | null;
    class_scope: string; class_year: string | null; class_parallel: string | null }[];
  lessons: DayBoardLesson[];
  periods: { name: string; start_time: string; end_time: string; is_break: number }[];
  rooms: { number: string; name: string; floor: number }[];
}

export interface ScheduleRoomDefaults {
  rooms: { number: string; name: string }[];
  classes: { class_year: string; class_parallel: string }[];
  tracks: { id: number; name: string; years: { year: string; student_count: number }[] }[];
  class_defaults: { class_year: string; class_parallel: string; room_number: string }[];
  track_defaults: { track_id: number; study_year: string; room_number: string }[];
}

export interface TrackRequirement {
  id: number;
  track_id: number;
  title: string;
  required: number;
  requires_file: number;
  years: string | null;
}

export interface TrackStats {
  track: string;
  total_students: number;
  requirements: { id: number; title: string; required: number; requires_file: number; years: string | null; applicable_count: number; completed_count: number }[];
  students: { id_number: string; name: string; year: string; applicable: number[]; completed: number[]; missing_required: number }[];
}

export interface Track {
  id: number;
  name: string;
  merged_into: number | null;
  merged_into_name: string | null;
  merged_from: { id: number; name: string }[];
  own_student_count: number;
  student_count: number;
  requirements: TrackRequirement[];
}

export interface TracksOverview {
  tracks: Track[];
  undefined_tracks: { name: string; student_count: number }[];
}

export interface StudentRequirement {
  id: number;
  title: string;
  required: number;
  requires_file: number;
  completed_at: string | null;
  completed_by: string | null;
  file_name: string | null;
}

export interface StudentRequirements {
  track: string | null;
  defined: boolean;
  requirements: StudentRequirement[];
}

export interface DataReportColumn {
  key: string;
  label: string;
}

export interface TrackReport {
  track: string;
  year: string;
  columns: DataReportColumn[];
  rows: Record<string, string | number>[];
}

export interface ClassReport {
  class_name: string;
  year: string;
  columns: DataReportColumn[];
  rows: Record<string, string | number>[];
  exams: { id: number; name: string; year: string | null }[];
}

export interface ScopedStudentReport {
  scope: 'class' | 'school' | 'track';
  class_name: string;
  track: string;
  count: number;
  rows: Record<string, string | number>[];
  exams: { id: number; name: string; year: string | null }[];
}

/** שיעור שחדרו תפוס בשבוע היעד בהעתקת שבוע */
export interface RoomCopyConflict {
  room_number: string;
  reason: string;
  taken_by?: string | null;
  date?: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  subject: string | null;
  class_year: string;
  class_parallel: number | string;
  teacher_name: string | null;
}

export interface ApprovedLeave { id: number; id_number: string; from_date: string; to_date: string; reason: string; created_by_name?: string; }

export interface CustomBarcode {
  id: number;
  name: string;
  description: string | null;
  active: boolean;
  code: string;
  scan_count: number;
  created_at: string;
}
export interface CustomBarcodeScan {
  id: number;
  id_number: string;
  name: string;
  class_name?: string | null;
  scan_date: string;
  scanned_at: string;
}
export interface CustomBarcodeScans {
  barcode: CustomBarcode;
  date: string | null;
  scans: CustomBarcodeScan[];
  days: { date: string; count: number }[];
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private base = '/api';

  constructor(public http: HttpClient) {}

  private requestContext(background: boolean) {
    return background ? backgroundLoadingContext() : undefined;
  }

  getEquipment(background = false) {
    return this.http.get<Equipment[]>(`${this.base}/equipment`, { context: this.requestContext(background) });
  }
  getScheduleRoomMap() {
    return this.http.get<{ number: string; name: string; floor: number; usable: number }[]>(`${this.base}/schedule/room-map`);
  }
  getScheduleRoomBookings(date: string, start: string, end: string) {
    return this.http.get<{ bookings: { room_number: string; cancelled?: boolean }[] }>(
      `${this.base}/schedule/room-bookings`, { params: { date, start, end } }
    );
  }
  getStudentsMissingRequirements() {
    return this.http.get<{ id_number: string; name: string; track: string; year: string; missing_required: number }[]>(
      `${this.base}/students/missing-requirements`
    );
  }
  getEquipmentById(id: number) { return this.http.get<Equipment>(`${this.base}/equipment/${id}`); }
  getEquipmentMaintenance(id: number) { return this.http.get<EquipmentMaintenanceRecord[]>(`${this.base}/equipment/${id}/maintenance`); }
  reportEquipmentMaintenance(id: number, description: string) {
    return this.http.post<{ id: number }>(`${this.base}/equipment/${id}/maintenance`, { description });
  }
  updateEquipmentMaintenance(id: number, recordId: number, data: {
    status: EquipmentMaintenanceRecord['status']; resolution_notes?: string;
  }) {
    return this.http.patch<{ success: boolean }>(`${this.base}/equipment/${id}/maintenance/${recordId}`, data);
  }
  getEquipmentByBarcode(barcode: string) { return this.http.get<Equipment>(`${this.base}/equipment/barcode/${barcode}`); }
  createEquipment(data: Partial<Equipment>) { return this.http.post<{id: number}>(`${this.base}/equipment`, data); }
  updateEquipment(id: number, data: Partial<Equipment>) { return this.http.put(`${this.base}/equipment/${id}`, data); }
  deleteEquipment(id: number) { return this.http.delete(`${this.base}/equipment/${id}`); }
  getNewBarcode() { return this.http.get<{barcode: string}>(`${this.base}/equipment/new-barcode`); }
  getBarcodeUrl(id: number) { return `${this.base}/equipment/${id}/barcode`; }
  getOrderReceiptBarcodeUrl(id: number) { return `${this.base}/loans/receipt-barcode/${id}`; }
  uploadImage(fd: FormData) { return this.http.post<{url: string}>(`${this.base}/upload`, fd); }

  getLoans(background = false) { return this.http.get<Loan[]>(`${this.base}/loans`, { context: this.requestContext(background) }); }
  getOverdueLoans(background = false) { return this.http.get<Loan[]>(`${this.base}/loans/overdue`, { context: this.requestContext(background) }); }
  getLoansByEquipment(id: number) { return this.http.get<Loan[]>(`${this.base}/loans/equipment/${id}`); }
  createLoan(data: Partial<Loan>) { return this.http.post<{id: number}>(`${this.base}/loans`, data); }
  returnLoan(id: number) { return this.http.put<{success:boolean; chargeAmount:number; isOverdue:boolean}>(`${this.base}/loans/${id}/return`, {}); }
  /** הסכום מחושב בשרת; paymentMethodId — כרטיס חדש שנשמר אחרי דחייה */
  chargeLoan(id: number, paymentMethodId?: number) {
    return this.http.put<{ success: boolean; message: string; amount?: number; card_last4?: string; isTest?: boolean }>(
      `${this.base}/loans/${id}/charge`, paymentMethodId != null ? { payment_method_id: paymentMethodId } : {});
  }
  getPaymentConfig() { return this.http.get<PaymentConfig>(`${this.base}/loans/payment-config`); }
  createPaymentSession() { return this.http.post<PaymentSession>(`${this.base}/loans/payment-sessions`, {}); }
  confirmPaymentSession(sessionId: string) { return this.http.post<SavedPaymentCard>(`${this.base}/loans/payment-sessions/${encodeURIComponent(sessionId)}/confirm`, {}); }
  cancelLoan(id: number) { return this.http.delete(`${this.base}/loans/${id}`); }
  getCalendarEvents(background = false) { return this.http.get<CalendarEvent[]>(`${this.base}/calendar-events`, { context: this.requestContext(background) }); }
  getCalendarEventById(id: number) { return this.http.get<CalendarEvent>(`${this.base}/calendar-events/${id}`); }
  createCalendarEvent(data: {
    title: string; event_date: string; end_date?: string; category: string; source_sheet: string;
    all_day: boolean; start_time: string; end_time: string;
    class_scope: 'all' | 'grade' | 'class'; class_year: string; class_parallel: string;
    is_school_holiday: boolean;
  }) {
    return this.http.post<{ id: number; ids: number[]; count: number }>(`${this.base}/calendar-events`, data);
  }
  updateCalendarEvent(id: number, data: {
    title?: string; event_date?: string; category?: string; notes: string;
    all_day?: boolean; start_time?: string; end_time?: string;
    class_scope?: 'all' | 'grade' | 'class'; class_year?: string; class_parallel?: string;
    is_school_holiday?: boolean;
  }) {
    return this.http.put<{ success: boolean }>(`${this.base}/calendar-events/${id}`, data);
  }
  deleteCalendarEvent(id: number) { return this.http.delete(`${this.base}/calendar-events/${id}`); }
  importCalendarWorkbook(file: File) {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<CalendarImportResult>(`${this.base}/calendar-events/import`, formData);
  }
  importTeachersExcel(file: File, mappings?: Record<string, string>) {
    const formData = new FormData();
    formData.append('file', file);
    if (mappings) formData.append('mappings', JSON.stringify(mappings));
    return this.http.post<TeacherImportResponse>(`${this.base}/teachers/import`, formData);
  }
  getTeacherSpecializationOptions() {
    return this.http.get<{ tracks: string[]; extras: string[]; options: string[] }>(`${this.base}/teachers/specialization-options`);
  }
  checkTeacherSpecializations() {
    return this.http.get<{ unknown: UnknownSpecializationItem[]; options: string[] }>(`${this.base}/teachers/specialization-check`);
  }
  fixTeacherSpecializations(mappings: Record<string, string>) {
    return this.http.put<{ updated: number }>(`${this.base}/teachers/specialization-fix`, { mappings });
  }
  importScheduleExcel(file: File, weekStart: string) {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('week_start', weekStart);
    return this.http.post<{ imported: number; skipped: number; errors?: string[]; error?: string }>(`${this.base}/schedule/import`, formData);
  }

  getCategories() { return this.http.get<Category[]>(`${this.base}/categories`); }
  createCategory(data: { name: string; icon: string; parent_id?: number | null }) { return this.http.post<Category>(`${this.base}/categories`, data); }
  deleteCategory(id: number) { return this.http.delete(`${this.base}/categories/${id}`); }
  getSubcategories(category: string) { return this.http.get<string[]>(`${this.base}/subcategories/${encodeURIComponent(category)}`); }

  getLaptopOverdue(background = false) { return this.http.get<any[]>(`${this.base}/laptops/overdue`, { context: this.requestContext(background) }); }

  getStudents(q?: string, background = false) { return this.http.get<Student[]>(`${this.base}/students${q ? '?q=' + encodeURIComponent(q) : ''}`, { context: this.requestContext(background) }); }
  getStudentYearPromotionStatus() {
    return this.http.get<{ can_undo: boolean }>(`${this.base}/students/promotion-status`);
  }
  promoteStudentYears(confirmation: string) {
    return this.http.post<{ success: boolean; updated: number; graduated: number; can_undo: boolean }>(`${this.base}/students/promote-year`, { confirmation });
  }
  undoStudentYearPromotion() {
    return this.http.post<{ success: boolean; undone: boolean; updated: number }>(`${this.base}/students/undo-promotion`, {});
  }
  addStudentWedding(id: string, date: string, venue: string) {
    return this.http.post<{ success: boolean }>(`${this.base}/students/${encodeURIComponent(id)}/wedding`, { date, venue });
  }
  createStudent(data: { id_number: string; name: string; first_name?: string; family_name?: string; phone?: string; track?: string; year?: string; parallel?: string; address?: string; birth_date?: string; birth_date_hebrew?: string }) {
    return this.http.post<{ id_number: string; name: string }>(`${this.base}/students`, data);
  }
  getStudentClasses() { return this.http.get<{ parallel: string; label: string; count: number }[]>(`${this.base}/students/classes`); }
  getStudentRequirementsSummary() { return this.http.get<Record<string, { total: number; completed: number; missing: number }>>(`${this.base}/students/requirements-summary`); }
  getStudent(id_number: string) { return this.http.get<Student>(`${this.base}/students/${id_number}`); }
  uploadStudentPhoto(id_number: string, file: File) {
    const fd = new FormData();
    fd.append('image', file);
    return this.http.post<{ url: string }>(`${this.base}/students/${encodeURIComponent(id_number)}/photo`, fd);
  }
  updateStudentPhoto(id_number: string, photo_url: string) {
    return this.http.patch<{ success: boolean }>(`${this.base}/students/${encodeURIComponent(id_number)}/photo`, { photo_url });
  }
  updateStudent(id_number: string, data: Pick<Student, 'name' | 'phone' | 'track' | 'year' | 'phone_code' | 'extra_data'> & Partial<Pick<Student, 'address' | 'birth_date' | 'birth_date_hebrew' | 'marital_status' | 'married_name' | 'personal_phone' | 'graduate_address' | 'wedding_date' | 'wedding_venue' | 'engagement_date'>> & { parallel?: string }) {
    return this.http.put(`${this.base}/students/${encodeURIComponent(id_number)}`, data);
  }
  deleteStudent(id_number: string) {
    return this.http.delete<{ success: boolean; id_number: string; name: string }>(`${this.base}/students/${encodeURIComponent(id_number)}`);
  }
  resetDatabase() {
    return this.http.post<{ success: boolean; message: string; cleared: Record<string, number> }>(
      `${this.base}/admin/reset-database`,
      { confirmation: 'מחיקת כל התלמידות' }
    );
  }

  getApprovalTypes() { return this.http.get<any[]>(`${this.base}/approval-types`); }
  createApprovalType(data: { name: string; template: string; type: 'single' | 'regular'; signer_ids: number[] }) {
    return this.http.post<any>(`${this.base}/approval-types`, data);
  }
  updateApprovalType(id: number, data: { name: string; template: string; type: 'single' | 'regular'; signer_ids: number[] }) {
    return this.http.put<{ success: boolean }>(`${this.base}/approval-types/${id}`, data);
  }
  uploadApprovalBackground(id: number, file: File) {
    const fd = new FormData();
    fd.append('image', file);
    return this.http.put<{ success: boolean }>(`${this.base}/approval-types/${id}/background`, fd);
  }
  removeApprovalBackground(id: number) {
    return this.http.delete<{ success: boolean }>(`${this.base}/approval-types/${id}/background`);
  }

  // ── חותמות לאישורים (מנהלת, מזכירה, מורה...) ──
  getApprovalSigners() { return this.http.get<ApprovalSigner[]>(`${this.base}/approval-signers`); }
  saveApprovalSigner(id: number | null, title: string, file?: File | null) {
    const fd = new FormData();
    fd.append('title', title);
    if (file) fd.append('image', file);
    return id
      ? this.http.put<ApprovalSigner>(`${this.base}/approval-signers/${id}`, fd)
      : this.http.post<ApprovalSigner>(`${this.base}/approval-signers`, fd);
  }
  deleteApprovalSigner(id: number) {
    return this.http.delete<{ success: boolean }>(`${this.base}/approval-signers/${id}`);
  }
  deleteApprovalType(id: number) { return this.http.delete(`${this.base}/approval-types/${id}`); }

  // ── Approval Requests (Workflow) ──
  getApprovalRequests(params: { status?: string; student_id?: string; q?: string; type_id?: number; page?: number; per_page?: number } = {}, background = false) {
    const p = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') p.set(k, String(v)); });
    return this.http.get<{ rows: any[]; total: number; page: number; per_page: number }>(
      `${this.base}/approval-requests?${p}`, { context: this.requestContext(background) });
  }
  getApprovalRequestStats(background = false) {
    return this.http.get<{ pending: number; approved: number; rejected: number; issued: number }>(
      `${this.base}/approval-requests/stats`, { context: this.requestContext(background) });
  }
  getApprovalRequest(id: number) { return this.http.get<any>(`${this.base}/approval-requests/${id}`); }
  createApprovalRequest(data: { approval_type_id?: number; requested_type?: string; student_id_number: string; requester_note?: string; requires_principal?: boolean }) {
    return this.http.post<{ id: number }>(`${this.base}/approval-requests`, data);
  }
  reviewApprovalRequest(id: number, decision: 'approved' | 'rejected', note = '') {
    return this.http.patch<{ success: boolean; status: string }>(`${this.base}/approval-requests/${id}/review`, { decision, note });
  }
  issueApprovalRequest(id: number) {
    return this.http.patch<{ success: boolean }>(`${this.base}/approval-requests/${id}/issue`, {});
  }
  updateApprovalRequestContent(id: number, title: string, body: string) {
    return this.http.patch<{ success: boolean; custom_title: string | null; custom_body: string | null }>(
      `${this.base}/approval-requests/${id}/content`, { title, body });
  }
  setApprovalRequestType(id: number, approvalTypeId: number) {
    return this.http.patch<{ success: boolean }>(`${this.base}/approval-requests/${id}/type`, { approval_type_id: approvalTypeId });
  }
  deleteApprovalRequest(id: number) { return this.http.delete(`${this.base}/approval-requests/${id}`); }

  getTracks() { return this.http.get<TracksOverview>(`${this.base}/tracks`); }
  createTrack(name: string) { return this.http.post<{ id: number; name: string }>(`${this.base}/tracks`, { name }); }
  renameTrack(id: number, name: string) { return this.http.put(`${this.base}/tracks/${id}`, { name }); }
  deleteTrack(id: number) { return this.http.delete(`${this.base}/tracks/${id}`); }
  mergeTrack(id: number, targetId: number | null) {
    return this.http.put(`${this.base}/tracks/${id}/merge`, { target_id: targetId });
  }
  createTrackRequirement(trackId: number, data: { title: string; required: boolean; requires_file?: boolean; years?: string[] }) {
    return this.http.post<{ id: number }>(`${this.base}/tracks/${trackId}/requirements`, data);
  }
  updateTrackRequirement(id: number, data: { title: string; required: boolean; requires_file?: boolean; years?: string[] }) {
    return this.http.put(`${this.base}/track-requirements/${id}`, data);
  }
  deleteTrackRequirement(id: number) { return this.http.delete(`${this.base}/track-requirements/${id}`); }
  createRequirementForTracks(data: { title: string; required: boolean; requires_file?: boolean; years?: string[]; track_ids: number[] }) {
    return this.http.post<{ added: number; skipped: number }>(`${this.base}/track-requirements/bulk`, data);
  }
  getTrackStats(id: number) { return this.http.get<TrackStats>(`${this.base}/tracks/${id}/stats`); }
  getDatabaseTrackReport(track: string, year: string) {
    return this.http.get<TrackReport>(`${this.base}/reports/track`, { params: { track, year } });
  }
  getDatabaseClassReport(className: string) {
    return this.http.get<ClassReport>(`${this.base}/reports/class`, { params: { class_name: className } });
  }
  getReportClasses() {
    return this.http.get<{ parallel: string; class_name: string; label: string; count: number }[]>(`${this.base}/reports/classes`);
  }
  getReportTracks() {
    return this.http.get<{ name: string; count: number }[]>(`${this.base}/reports/tracks`);
  }
  getScopedStudentReport(params: { scope: 'class' | 'school' | 'track'; class_name?: string; track?: string }) {
    const query: Record<string, string> = { scope: params.scope };
    if (params.class_name) query['class_name'] = params.class_name;
    if (params.track) query['track'] = params.track;
    return this.http.get<ScopedStudentReport>(`${this.base}/reports/data`, { params: query });
  }
  requirementFileUrl(id_number: string, requirementId: number) {
    return `${this.base}/students/${encodeURIComponent(id_number)}/requirements/${requirementId}/file`;
  }
  uploadRequirementFile(id_number: string, requirementId: number, file: File) {
    const form = new FormData();
    form.append('file', file);
    return this.http.post(this.requirementFileUrl(id_number, requirementId), form);
  }
  getStudentRequirements(id_number: string) {
    return this.http.get<StudentRequirements>(`${this.base}/students/${encodeURIComponent(id_number)}/requirements`);
  }
  setStudentRequirement(id_number: string, requirementId: number, completed: boolean) {
    return this.http.put(`${this.base}/students/${encodeURIComponent(id_number)}/requirements/${requirementId}`, { completed });
  }

  // ── Exams ──
  getExams(background = false) { return this.http.get<any[]>(`${this.base}/exams`, { context: this.requestContext(background) }); }
  getExam(id: number) { return this.http.get<any>(`${this.base}/exams/${id}`); }
  createExam(data: { name: string; subject?: string; track?: string; year?: string; exam_date?: string; parallel?: string; start_time?: string; end_time?: string }) { return this.http.post<{ id: number }>(`${this.base}/exams`, data); }
  deleteExam(id: number) { return this.http.delete(`${this.base}/exams/${id}`); }
  setExamRegistrationOpen(id: number, open: boolean) { return this.http.put<{ ok: boolean; open_registration: boolean }>(`${this.base}/exams/${id}/registration`, { open }); }
  generateExamCodes(id: number, data: { track?: string; year?: string; id_number?: string; parallel?: string }) { return this.http.post<{ created: number }>(`${this.base}/exams/${id}/codes`, data); }
  getExamCode(code: string) { return this.http.get<any>(`${this.base}/exam-codes/${encodeURIComponent(code)}`); }
  setExamCodeGrade(code: string, grade: number) { return this.http.put(`${this.base}/exam-codes/${encodeURIComponent(code)}/grade`, { grade }); }
  getExamStats() { return this.http.get<{ byStudent: any[]; byExam: any[] }>(`${this.base}/exams-stats/summary`); }
  getStudentExams(id_number: string) { return this.http.get<any[]>(`${this.base}/students/${encodeURIComponent(id_number)}/exams`); }
  setStudentExamGrade(id_number: string, exam_id: number, grade: number | null) {
    return this.http.put<{ success: boolean; grade: number | null }>(
      `${this.base}/students/${encodeURIComponent(id_number)}/exams/${exam_id}/grade`,
      { grade }
    );
  }
  saveExamGrades(exam_id: number, grades: { id_number: string; grade: number | null }[]) {
    return this.http.put<{ success: boolean; saved: number; cleared: number }>(`${this.base}/exams/${exam_id}/grades`, { grades });
  }
  getExamBarcodeUrl(code: string) { return `${this.base}/exam-codes/${encodeURIComponent(code)}/barcode`; }
  getExamTemplate(id: number) { return this.http.get<any>(`${this.base}/exams/${id}/template`); }
  saveExamTemplate(id: number, data: { template_type: string; questions: any[] }) { return this.http.put<{ success: boolean }>(`${this.base}/exams/${id}/template`, data); }

  // ── דפים אישיים ──
  getPageTopics(background = false) { return this.http.get<any[]>(`${this.base}/pages/topics`, { context: this.requestContext(background) }); }
  createPageTopic(name: string) { return this.http.post<{ id: number; name: string }>(`${this.base}/pages/topics`, { name }); }
  deletePageTopic(id: number, force = false) { return this.http.delete<{ success: boolean; deleted_pages: number }>(`${this.base}/pages/topics/${id}${force ? '?force=1' : ''}`); }
  getTopicPages(topicId: number) { return this.http.get<any[]>(`${this.base}/pages/topics/${topicId}/pages`); }
  createPage(topicId: number, data: { title: string; body: string; visibility: 'private' | 'public' }) {
    return this.http.post<{ id: number }>(`${this.base}/pages/topics/${topicId}/pages`, data);
  }
  getPage(id: number) { return this.http.get<any>(`${this.base}/pages/${id}`); }
  updatePage(id: number, data: { title: string; body: string; visibility: 'private' | 'public' }) {
    return this.http.put<{ success: boolean }>(`${this.base}/pages/${id}`, data);
  }
  deletePage(id: number) { return this.http.delete<{ success: boolean }>(`${this.base}/pages/${id}`); }
  requestPageAccess(id: number) { return this.http.post<{ status: string }>(`${this.base}/pages/${id}/request-access`, {}); }
  getPageRequests(id: number) { return this.http.get<any[]>(`${this.base}/pages/${id}/requests`); }
  decidePageRequest(requestId: number, status: 'approved' | 'denied') {
    return this.http.put<{ success: boolean; status: string }>(`${this.base}/pages/requests/${requestId}`, { status });
  }
  getIncomingPageRequests(background = false) { return this.http.get<any[]>(`${this.base}/pages/requests/incoming`, { context: this.requestContext(background) }); }
  globalSearch(q: string) { return this.http.get<{ students: any[]; equipment: any[]; examCodes: any[]; teachers: any[]; pages: any[]; calendarEvents: any[]; exams: any[] }>(`${this.base}/search?q=${encodeURIComponent(q)}`); }

  // ── Teachers ──
  getTeacher(id: number) { return this.http.get<any>(`${this.base}/teachers/${id}`); }
  getTeacherProfile(id: number) { return this.http.get<any>(`${this.base}/teachers/${id}/profile`); }
  getMyTeacherProfile() { return this.http.get<any>(`${this.base}/teachers/profile`); }
  getTeachers(q?: string) { return this.http.get<any[]>(`${this.base}/teachers${q ? '?q=' + encodeURIComponent(q) : ''}`); }
  exportTeachersExcel() { return this.http.get(`${this.base}/teachers/export`, { responseType: 'blob' }); }
  createTeacher(data: { name: string; subject?: string; phone?: string; email?: string; specialization?: string }) { return this.http.post<any>(`${this.base}/teachers`, data); }
  updateTeacher(id: number, data: { name: string; subject?: string; phone?: string; email?: string; specialization?: string; active?: number }) { return this.http.put<{success:boolean}>(`${this.base}/teachers/${id}`, data); }
  deleteTeacher(id: number) { return this.http.delete(`${this.base}/teachers/${id}`); }
  deleteAllTeachers() {
    return this.http.delete<{ success: boolean; deleted: number }>(
      `${this.base}/teachers`,
      { body: { confirmation: 'מחיקת כל המורות' } }
    );
  }
  getTeacherCredentials(id: number) { return this.http.get<any>(`${this.base}/teachers/${id}/credentials`); }
  updateTeacherCredentials(id: number, data: { username: string; password: string; id_number: string }) {
    return this.http.put<any>(`${this.base}/teachers/${id}/credentials`, data);
  }
  importTeacherCredentials(file: File) {
    const fd = new FormData(); fd.append('file', file);
    return this.http.post<{ imported: number; skipped: number }>(`${this.base}/teachers/import-credentials`, fd);
  }

  // ── Schedule ──
  getKodeshAvailability() {
    return this.http.get<{
      kodesh: Record<string, Record<string, string>>;
      instruction: Record<string, Record<string, { start: string; end: string }>>;
    }>(`${this.base}/schedule/kodesh-availability`);
  }
  getSchedule(week?: string) { return this.http.get<{week_start:string; slots:any[]; events: CalendarEvent[]}>(`${this.base}/schedule${week ? '?week=' + week : ''}`); }
  getScheduleDayBoard(date?: string) {
    return this.http.get<ScheduleDayBoard>(`${this.base}/schedule/day-board`, { params: date ? { date } : {} });
  }
  getScheduleRoomDefaults() { return this.http.get<ScheduleRoomDefaults>(`${this.base}/schedule/room-defaults`); }
  updateScheduleRoomDefault(data: {
    kind: 'class' | 'track'; class_year?: string; class_parallel?: string;
    track_id?: number; study_year?: string; room_number: string | null;
  }) { return this.http.put<{ success: boolean }>(`${this.base}/schedule/room-defaults`, data); }
  applyScheduleRoomDefaults() {
    return this.http.post<{ success: boolean; kodeshAssigned: number; trackAssigned: number; skippedConflicts: number }>(
      `${this.base}/schedule/room-defaults/apply`, {}
    );
  }
  getScheduleYearEnd() { return this.http.get<{through_date:string}>(`${this.base}/schedule/school-year-end`); }
  updateScheduleYearEnd(throughDate: string) {
    return this.http.put<{through_date:string}>(`${this.base}/schedule/school-year-end`, { through_date: throughDate });
  }
  createScheduleSlot(data: any) { return this.http.post<{ id?: number; ids?: number[]; count?: number; weeks?: number }>(`${this.base}/schedule`, data); }
  updateScheduleSlot(id: number, data: {
    teacher_id: number; day_of_week: number; start_time: string; end_time: string | null; subject: string | null;
    change_scope: 'once' | 'permanent'; change_category: string; change_reason: string; allow_conflicts?: boolean;
  }) {
    return this.http.put<{success:boolean}>(`${this.base}/schedule/${id}`, data);
  }
  deleteScheduleSlot(id: number, change: { change_scope: 'once' | 'permanent'; change_category: string; change_reason: string }) {
    return this.http.request<{success:boolean; deleted:number}>('DELETE', `${this.base}/schedule/${id}`, { body: change });
  }
  getLessonPeriods() { return this.http.get<any[]>(`${this.base}/schedule/periods`); }
  createLessonPeriod(data: any) { return this.http.post<{id:number}>(`${this.base}/schedule/periods`, data); }
  updateLessonPeriod(id: number, data: any) { return this.http.put(`${this.base}/schedule/periods/${id}`, data); }
  deleteLessonPeriod(id: number) { return this.http.delete(`${this.base}/schedule/periods/${id}`); }
  getTrackScheduleMeta() {
    return this.http.get<{
      tracks: { id: number; name: string; years: { year: string; student_count: number }[] }[];
      teachers: { id: number; name: string; subject: string | null; specialization: string | null; track_ids: number[] }[];
      periods: { id: number; name: string; start_time: string; end_time: string; is_break: number }[];
      rooms: { number: string; name: string }[];
      room_defaults: { track_id: number; study_year: string; room_number: string }[];
    }>(`${this.base}/track-schedules`);
  }
  getTrackSchedule(trackId: number, studyYear: string) {
    return this.http.get<{
      track: { id: number; name: string };
      study_year: string;
      student_count: number;
      slots: any[];
    }>(`${this.base}/track-schedules/${trackId}/${encodeURIComponent(studyYear)}`);
  }
  createTrackScheduleSlot(trackId: number, studyYear: string, data: {
    teacher_id: number; day_of_week: number; start_time: string; end_time: string;
    subject?: string; room_number?: string | null;
  }) {
    return this.http.post<{ id: number }>(`${this.base}/track-schedules/${trackId}/${encodeURIComponent(studyYear)}`, data);
  }
  updateTrackScheduleSlot(id: number, data: {
    teacher_id: number; start_time: string; end_time: string; subject?: string; room_number?: string | null;
  }) {
    return this.http.put<{ success: boolean }>(`${this.base}/track-schedules/slots/${id}`, data);
  }
  deleteTrackScheduleSlot(id: number) {
    return this.http.delete<{ success: boolean }>(`${this.base}/track-schedules/slots/${id}`);
  }
  importTrackSchedule(file: File, dryRun: boolean, trackMap: Record<string, number | null> = {}, teacherMap: Record<string, number | 'new' | null> = {}) {
    const form = new FormData();
    form.append('file', file);
    form.append('dry_run', dryRun ? '1' : '0');
    form.append('track_map', JSON.stringify(trackMap));
    form.append('teacher_map', JSON.stringify(teacherMap));
    return this.http.post<{
      dry_run: boolean; applied: boolean; lessons: number; removed: number;
      unresolved_tracks: string[]; unresolved_teachers: string[];
      years: { track: string; study_year: string; lessons: number }[]; warnings: string[];
    }>(`${this.base}/track-schedules/import`, form);
  }
  copyWeekSchedule(from: string, to: string, change: { change_category: string; change_reason: string }, skipRoomConflicts = false) {
    return this.http.post<{copied:number; skipped:number; to_week:string; rooms_skipped?: RoomCopyConflict[]}>(
      `${this.base}/schedule/copy-week`,
      { from_week: from, to_week: to, ...change, skip_room_conflicts: skipRoomConflicts }
    );
  }
  copySchoolYearSchedule(sourceWeek: string) {
    return this.http.post<{ inserted: number; linked: number; skipped: number; source_week: string; through_date: string; rooms_skipped?: RoomCopyConflict[] }>(
      `${this.base}/schedule/copy-school-year`, { source_week: sourceWeek }
    );
  }
  fillEmptyScheduleWeeks() {
    return this.http.post<{ success: boolean; weeks_filled: number; lessons_copied: number; rooms_skipped?: RoomCopyConflict[] }>(
      `${this.base}/schedule/fill-empty-weeks`, {}
    );
  }
  fillPastScheduleWeeks(from_date: string, source_week: string) {
    return this.http.post<{ success: boolean; weeks_filled: number; lessons_copied: number; rooms_skipped?: RoomCopyConflict[] }>(
      `${this.base}/schedule/fill-past-weeks`, { from_date, source_week }
    );
  }
  deleteWeekSchedule(week: string, change: { change_category: string; change_reason: string }) {
    return this.http.request<{deleted:number}>('DELETE', `${this.base}/schedule/week/${week}`, { body: change });
  }

  // ── Attendance Sheets ──
  getWeeklySheets(week?: string) { return this.http.get<{week_start:string; sheets:any[]; changes:any[]}>(`${this.base}/attendance/weekly-sheets${week ? '?week=' + week : ''}`); }
  getTrackWeeklySheets(week?: string) { return this.http.get<{week_start:string; sheets:any[]}>(`${this.base}/attendance/track-weekly-sheets${week ? '?week=' + week : ''}`); }
  getAttendanceBarcodeUrl(code: string) { return `${this.base}/attendance/barcode?code=${encodeURIComponent(code)}`; }
  getStudentAttendanceBarcodeUrl(id_number: string) { return `${this.base}/attendance/student-barcode/${encodeURIComponent(id_number)}`; }

  // ── Attendance Sessions ──
  // ברקודים מותאמים (מסך ניהול > ברקודים)
  getCustomBarcodes() { return this.http.get<CustomBarcode[]>(`${this.base}/attendance/custom-barcodes`); }
  createCustomBarcode(data: { name: string; description?: string }) { return this.http.post<CustomBarcode>(`${this.base}/attendance/custom-barcodes`, data); }
  updateCustomBarcode(id: number, data: Partial<Pick<CustomBarcode, 'name' | 'description' | 'active'>>) { return this.http.put<CustomBarcode>(`${this.base}/attendance/custom-barcodes/${id}`, data); }
  deleteCustomBarcode(id: number) { return this.http.delete<{ success: boolean }>(`${this.base}/attendance/custom-barcodes/${id}`); }
  resolveCustomBarcode(code: string) { return this.http.get<CustomBarcode>(`${this.base}/attendance/custom-barcodes/resolve`, { params: { code } }); }
  getCustomBarcodeScans(id: number, date?: string) {
    return this.http.get<CustomBarcodeScans>(`${this.base}/attendance/custom-barcodes/${id}/scans`, { params: date ? { date } : {} });
  }
  recordCustomBarcodeScan(id: number, id_number: string) { return this.http.post<CustomBarcodeScan & { already: boolean }>(`${this.base}/attendance/custom-barcodes/${id}/scans`, { id_number }); }
  deleteCustomBarcodeScan(id: number, scanId: number) { return this.http.delete<{ success: boolean }>(`${this.base}/attendance/custom-barcodes/${id}/scans/${scanId}`); }
  scanAttendanceBarcode(barcode: string) { return this.http.post<any>(`${this.base}/attendance/scan-session`, { barcode }); }
  getAttendanceSession(id: number) { return this.http.get<any>(`${this.base}/attendance/sessions/${id}`); }
  markAbsent(sessionId: number, id_number: string) { return this.http.post<any>(`${this.base}/attendance/sessions/${sessionId}/absent`, { id_number }); }
  markLate(sessionId: number, id_number: string) { return this.http.post<any>(`${this.base}/attendance/sessions/${sessionId}/late`, { id_number }); }
  lockSession(sessionId: number) { return this.http.post<{success:boolean}>(`${this.base}/attendance/sessions/${sessionId}/lock`, {}); }
  submitSessionRecords(sessionId: number, records: {id_number: string; status: string}[]) {
    return this.http.put<{success:boolean}>(`${this.base}/attendance/sessions/${sessionId}/records`, { records });
  }
  getStudentAttendance(id_number: string) { return this.http.get<any>(`${this.base}/students/${encodeURIComponent(id_number)}/attendance`); }
  addApprovedLeave(id_number: string, data: { from_date: string; to_date: string; reason: string }) {
    return this.http.post<ApprovedLeave>(`${this.base}/attendance/approved-leave/${encodeURIComponent(id_number)}`, data);
  }
  deleteApprovedLeave(id_number: string, leave_id: number) {
    return this.http.delete<{ success: boolean }>(`${this.base}/attendance/approved-leave/${encodeURIComponent(id_number)}/${leave_id}`);
  }
  getAttendanceStudentsReport() { return this.http.get<any>(`${this.base}/attendance/students-report`); }
  getStudentFamilyEventDates(id_number: string) { return this.http.get<{ events: { id: string; label: string; enabled: boolean; date: string | null }[] }>(`${this.base}/students/${encodeURIComponent(id_number)}/family-event-dates`); }
  saveStudentFamilyEventDate(id_number: string, eventId: string, date: string | null) {
    return this.http.put<{ date: string | null }>(`${this.base}/students/${encodeURIComponent(id_number)}/family-event-dates/${encodeURIComponent(eventId)}`, { date });
  }
  saveStudentAttendanceThresholds(id_number: string, body: { kodesh_min_pct: number | null; track_min_pct: number | null }) {
    return this.http.put<any>(`${this.base}/students/${encodeURIComponent(id_number)}/attendance-thresholds`, body);
  }
  getAttendanceThresholds() { return this.http.get<any>(`${this.base}/attendance/thresholds`); }
  saveAttendanceThresholds(thresholds: { kodesh_min_pct: number; track_min_pct: number; warning_margin_pct: number }) {
    return this.http.put<any>(`${this.base}/attendance/thresholds`, thresholds);
  }
  issueAttendanceLetter(body: { id_number: string; letter_type: 'warning' | 'reprimand'; category: 'קודש' | 'מסלול' | 'כללי' | 'שיעור'; subject?: string; note?: string; notify_student?: boolean }) {
    return this.http.post<any>(`${this.base}/attendance/letters`, body);
  }
  updateStudentParallel(id_number: string, parallel: string) {
    return this.http.put<{success:boolean}>(`${this.base}/students/${encodeURIComponent(id_number)}/parallel`, { parallel });
  }
  // תיק סרוק
  getStudentDocuments(id_number: string) { return this.http.get<any[]>(`${this.base}/students/${encodeURIComponent(id_number)}/documents`); }
  uploadStudentDocument(id_number: string, file: File) {
    const fd = new FormData(); fd.append('file', file);
    return this.http.post<{id:number; file_name:string; file_url:string}>(`${this.base}/students/${encodeURIComponent(id_number)}/documents`, fd);
  }
  deleteStudentDocument(id_number: string, doc_id: number) { return this.http.delete(`${this.base}/students/${encodeURIComponent(id_number)}/documents/${doc_id}`); }
  // לוח מודעות
  getStudentNotices(id_number: string) { return this.http.get<any[]>(`${this.base}/students/${encodeURIComponent(id_number)}/notices`); }
  createStudentNotice(id_number: string, data: { title: string; body: string; notice_date: string; visibility: string }) {
    return this.http.post<{id:number}>(`${this.base}/students/${encodeURIComponent(id_number)}/notices`, data);
  }
  deleteStudentNotice(id_number: string, notice_id: number) { return this.http.delete(`${this.base}/students/${encodeURIComponent(id_number)}/notices/${notice_id}`); }

  // ── הדפסה צבעונית ──
  getColorPrints() { return this.http.get<any[]>(`${this.base}/color-prints`); }
  importColorPrints(file: File) {
    const fd = new FormData();
    fd.append('file', file);
    return this.http.post<{ imported: number; year_groups: string[] }>(`${this.base}/color-prints/import`, fd);
  }
  useColorPrint(id: number) {
    return this.http.post<{ success: boolean; used: number; remaining: number }>(`${this.base}/color-prints/${id}/use`, {});
  }
  patchColorPrint(id: number, data: { quota?: number; used?: number }) {
    return this.http.patch<{ success: boolean; id: number; quota: number; used: number; remaining: number }>(`${this.base}/color-prints/${id}`, data);
  }

  // ── Advanced Search ──
  advancedSearch(params: { q?: string; type?: string; date_from?: string; date_to?: string; year?: string; track?: string; page?: number; per_page?: number }) {
    const p = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') p.set(k, String(v)); });
    return this.http.get<{ results: any[]; total: number; page: number; per_page: number; type: string; query: any }>(`${this.base}/search/advanced?${p}`);
  }

  // ── Activity Log ──
  getActivity(params: { limit?: number; page?: number; user_id?: number; item_type?: string; action?: string; date_from?: string; date_to?: string } = {}) {
    const p = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') p.set(k, String(v)); });
    return this.http.get<{ rows: any[]; total: number; page: number; limit: number; users: any[] }>(`${this.base}/activity?${p}`);
  }

  // ── Integrations / iCal ──
  getIntegrations() { return this.http.get<any[]>(`${this.base}/integrations`); }
  getICalUrl(type: 'calendar' | 'exams' | 'loans', params?: Record<string, string>) {
    const p = params ? '?' + new URLSearchParams(params).toString() : '';
    return `${this.base}/integrations/${type}.ics${p}`;
  }

  // ── Backups ──
  getBackups() { return this.http.get<any[]>(`${this.base}/backups`); }
  createBackupNow() { return this.http.post<any>(`${this.base}/backups/create`, {}); }
  restoreBackup(name: string) { return this.http.post<any>(`${this.base}/backups/${name}/restore`, { confirm: 'restore' }); }
  deleteBackup(name: string) { return this.http.delete(`${this.base}/backups/${name}`); }
}